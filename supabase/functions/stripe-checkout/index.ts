import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { STRIPE_CURRENCIES, STRIPE_MINIMUM_MINOR, placeOrdersFromSession, stripeRequest } from '../_shared/stripe.ts';

// Stripe checkout for events priced in pounds or dollars (Ghana events go through Paystack). Two calls from the app:
//   { items, promo_code, notes }        -> prices the cart ON THE SERVER (_price_cart, same as Paystack) and returns the
//                                          URL of Stripe's own payment page for exactly that amount, in the event's currency.
//   { action: 'confirm', session_id }   -> after the guest comes back: asks Stripe whether that payment went through and,
//                                          only if it did, creates the bookings (or returns them if the webhook already did).
// The app never sends a price, and a booking is never made from the app's word alone.
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

    try {
        const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
        const { data: { user } } = await admin.auth.getUser(token);
        if (!user) return json({ ok: false, error: 'not_signed_in' }, 401);

        const body = await req.json();

        // ---- The guest is back from Stripe's page: confirm and book ----
        if (body.action === 'confirm') {
            if (!body.session_id) return json({ ok: false, error: 'session_id_required' }, 400);
            const session = await stripeRequest('GET', `checkout/sessions/${encodeURIComponent(body.session_id)}`);
            // Only the guest who started this payment can confirm it
            if ((session.metadata?.user_id || session.client_reference_id) !== user.id) return json({ ok: false, error: 'not_your_payment' }, 403);
            if (session.payment_status !== 'paid') return json({ ok: false, error: 'payment_not_confirmed', status: session.status }, 402);
            const placed = await placeOrdersFromSession(admin, session);
            return json(placed, placed?.ok ? 200 : 400);
        }

        // ---- Start a payment ----
        const { items, promo_code, notes } = body;
        const { data: quote, error: quoteError } = await admin.rpc('_price_cart', { p_user: user.id, p_items: items, p_promo: promo_code || null });
        if (quoteError) return json({ ok: false, error: quoteError.message }, 500);
        if (!quote?.ok) return json(quote, 400);

        // The cart's currency comes from its events, never from the app. One currency per cart, and it must be a Stripe one.
        const listingIds = (quote.items || []).map((i: { listing_id: string }) => i.listing_id);
        const { data: listings, error: listingsError } = await admin.from('listings').select('id, title, currency').in('id', listingIds);
        if (listingsError) return json({ ok: false, error: listingsError.message }, 500);
        const currencies = [...new Set((listings || []).map((l: { currency: string | null }) => (l.currency || 'GHS').toUpperCase()))];
        if (currencies.length !== 1) return json({ ok: false, error: 'mixed_currencies' }, 400);
        const currency = currencies[0] as string;
        if (!STRIPE_CURRENCIES.includes(currency)) return json({ ok: false, error: 'not_a_stripe_currency', currency }, 400);

        // £45.00 -> 4500 pence, $45.00 -> 4500 cents
        const amount = Math.round(Number(quote.total) * 100);
        if (!Number.isFinite(amount) || amount < STRIPE_MINIMUM_MINOR) return json({ ok: false, error: 'amount_too_small' }, 400);

        // The cart travels with the payment (Stripe metadata, max 500 characters a value) so the webhook can book it.
        const cart = JSON.stringify((items || []).map((i: { listing_id: string; quantity: number }) => ({ listing_id: i.listing_id, quantity: i.quantity })));
        if (cart.length > 500) return json({ ok: false, error: 'cart_too_large' }, 400);

        const titles = (listings || []).map((l: { title: string | null }) => l.title || 'Event').join(', ');
        const seats = (quote.items || []).reduce((n: number, i: { quantity: number }) => n + Number(i.quantity || 0), 0);
        const returnUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/stripe-return`;
        const metadata = {
            user_id: user.id,
            items: cart,
            promo_code: quote.promo_code || '',
            notes: String(notes || '').slice(0, 500),
        };

        const session = await stripeRequest('POST', 'checkout/sessions', {
            mode: 'payment',
            client_reference_id: user.id,
            customer_email: user.email || undefined,
            line_items: [{
                quantity: 1,
                price_data: {
                    currency: currency.toLowerCase(),
                    unit_amount: amount,
                    product_data: { name: `${seats} ${seats === 1 ? 'seat' : 'seats'}: ${titles}`.slice(0, 250) },
                },
            }],
            metadata,
            payment_intent_data: { metadata, description: `YenDidii booking: ${titles}`.slice(0, 250) },
            // Stripe needs web addresses here; stripe-return sends the guest straight back into the app.
            success_url: `${returnUrl}?status=success&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${returnUrl}?status=cancel`,
            // A payment page left open closes after 30 minutes (Stripe's minimum), so seats aren't paid for long after
            expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
        });

        return json({ ok: true, url: session.url, session_id: session.id, currency, total: quote.total });
    } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }, 500);
    }
});
