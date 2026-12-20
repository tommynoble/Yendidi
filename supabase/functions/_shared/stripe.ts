// Shared Stripe helpers for the stripe-checkout and stripe-webhook functions.
// The Stripe secret key only ever lives in Supabase secrets (STRIPE_SECRET_KEY), never in the app.
// Talks to Stripe's REST API directly (form-encoded, like Stripe's own docs), so no extra library is needed.

// Events priced in these currencies are paid through Stripe (see lib/countries.ts in the app: GB and US use Stripe,
// Ghana uses Paystack). All three are 2-decimal currencies, so £45.00 = 4500 pence and $45.00 = 4500 cents.
export const STRIPE_CURRENCIES = ['GBP', 'USD'];

// Stripe's smallest charge is about 30p / 50¢; anything below is refused before a payment page is made.
export const STRIPE_MINIMUM_MINOR = 50;

const flatten = (value: unknown, prefix: string, out: URLSearchParams) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out));
    else if (typeof value === 'object') Object.entries(value as Record<string, unknown>).forEach(([k, v]) => flatten(v, prefix ? `${prefix}[${k}]` : k, out));
    else out.append(prefix, String(value));
};

// extraHeaders: e.g. an Idempotency-Key, so a retried refund can never be sent twice
export async function stripeRequest(method: 'GET' | 'POST', path: string, params?: Record<string, unknown>, extraHeaders?: Record<string, string>) {
    const secretKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!secretKey) throw new Error('Stripe is not configured on the server yet.');
    const body = new URLSearchParams();
    if (params) flatten(params, '', body);
    const res = await fetch(`https://api.stripe.com/v1/${path}${method === 'GET' && params ? `?${body}` : ''}`, {
        method,
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', ...(extraHeaders || {}) },
        body: method === 'POST' ? body : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Stripe error (${res.status})`);
    return data;
}

// Checks the Stripe-Signature header on a webhook (HMAC-SHA256 of "timestamp.payload" with the webhook secret), so only
// Stripe itself can tell us a payment went through. Rejects signatures older than 5 minutes (replays).
export async function verifyStripeSignature(payload: string, header: string | null, secret: string) {
    if (!header) return false;
    const parts = Object.fromEntries(header.split(',').map(p => p.split('=') as [string, string]).filter(p => p.length === 2));
    const timestamp = parts['t'];
    const signatures = header.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
    if (!timestamp || signatures.length === 0) return false;
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
    const expected = Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('');
    // constant-time compare
    return signatures.some(sig => sig.length === expected.length && [...sig].reduce((d, c, i) => d | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0);
}

// Turns a paid Stripe checkout into bookings, through the same place_paid_orders step Paystack uses: it re-prices the
// cart on the server, checks the amount paid matches, locks the seats, and only ever creates a booking once per payment
// (the checkout session id is the payment reference). Called by the webhook and by the app's "I'm back" check, whichever
// comes first; the second one just gets the same bookings back.
// If Stripe took the money but the booking can't be made (e.g. the last seat went in the meantime), the guest is refunded.
// deno-lint-ignore no-explicit-any
export async function placeOrdersFromSession(admin: any, session: any) {
    if (session?.payment_status !== 'paid') return { ok: false, error: 'payment_not_confirmed' };

    const meta = session.metadata || {};
    const userId = meta.user_id || session.client_reference_id;
    let items: unknown;
    try { items = JSON.parse(meta.items || '[]'); } catch { items = []; }
    if (!userId || !Array.isArray(items) || items.length === 0) return { ok: false, error: 'session_missing_cart' };

    // A payment we already handed back (see below) must never turn into a booking later, e.g. when a seat frees up and the
    // app or Stripe asks again. Bookings that already exist for this payment are still returned as normal.
    const { data: existing } = await admin.from('orders').select('id').eq('payment_reference', session.id).limit(1);
    if ((!existing || existing.length === 0) && session.payment_intent) {
        const intent = await stripeRequest('GET', `payment_intents/${session.payment_intent}`, { 'expand[]': 'latest_charge' });
        if ((intent?.latest_charge?.amount_refunded ?? 0) > 0) return { ok: false, error: 'payment_refunded' };
    }

    const { data: placed, error } = await admin.rpc('place_paid_orders', {
        p_user: userId,
        p_reference: session.id,
        p_paid_pesewas: session.amount_total, // smallest unit (pence / cents); the name is from the cedi-only days
        p_items: items,
        p_promo: meta.promo_code || null,
        p_method: 'stripe',
        p_notes: meta.notes || null,
    });

    if (error || !placed?.ok) {
        const message = error?.message || placed?.error || 'booking_failed';
        // Only a definite "this cart can't be booked" (seats gone, event closed or cancelled, price changed) refunds. Anything
        // else (e.g. the database briefly unreachable) is left for Stripe's webhook retry, so a good payment isn't refunded.
        const definite = /cart_invalid|amount_mismatch/.test(message);
        if (!definite) return { ok: false, error: message, retry: true };
        // Paid but no booking: give the money back rather than keep it for nothing.
        if (session.payment_intent) {
            try {
                await stripeRequest('POST', 'refunds', { payment_intent: session.payment_intent, reason: 'requested_by_customer', metadata: { why: 'booking_failed' } });
            } catch (refundErr) {
                console.error('stripe refund after failed booking did not go through', session.id, refundErr);
            }
        }
        return { ok: false, error: message, refunded: true };
    }
    return placed;
}
