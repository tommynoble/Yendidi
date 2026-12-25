import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// The only way an order gets created. The app sends the cart (listing ids + quantities) and a promo code, never a price.
//   preflight: true  -> returns the server's price for the cart so the app knows what to charge. Nothing is created.
//   otherwise        -> confirms the payment with Paystack, then creates the orders only if the amount paid matches the
//                       server's price for that cart (see place_paid_orders in the database).
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// Launch switch. While the secret FREE_RESERVATIONS is "true", a seat is confirmed without taking any payment (no Paystack check).
// Delete the secret (or set it to anything else) when live payments are ready and every seat has to be paid for again.
const FREE_RESERVATIONS = Deno.env.get('FREE_RESERVATIONS') === 'true';
// Paystack (cedi events) takes real bookings only once the PAYSTACK_LIVE secret is "true". Until then Ghana events show
// "Booking opens soon" in the app, and this refuses them too, so a changed app can't book with a test payment.
const PAYSTACK_LIVE = Deno.env.get('PAYSTACK_LIVE') === 'true';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

    try {
        const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
        const { data: { user } } = await admin.auth.getUser(token);
        if (!user) return json({ ok: false, error: 'not_signed_in' }, 401);

        const { items, promo_code, preflight, reference, payment_method, notes } = await req.json();

        const { data: quote, error: quoteError } = await admin.rpc('_price_cart', { p_user: user.id, p_items: items, p_promo: promo_code || null });
        if (quoteError) return json({ ok: false, error: quoteError.message }, 500);

        if (preflight) return json(quote);
        if (!quote?.ok) return json(quote, 400);
        if (!reference) return json({ ok: false, error: 'reference_required' }, 400);

        // Free reservations: the server's own price is recorded as the amount, no money is taken, and the order is marked as a free one.
        if (FREE_RESERVATIONS) {
            const { data: freePlaced, error: freeError } = await admin.rpc('place_paid_orders', {
                p_user: user.id,
                p_reference: reference,
                p_paid_pesewas: Math.round(Number(quote.total) * 100),
                p_items: items,
                p_promo: promo_code || null,
                p_method: 'free',
                p_notes: notes || null,
            });
            if (freeError) return json({ ok: false, error: freeError.message }, 400);
            return json(freePlaced);
        }

        // Paid bookings through here are cedi events only: $ and £ events are paid on Stripe's page (stripe-checkout),
        // so a cart in any other currency is refused instead of being matched against a Paystack (cedi) payment.
        const listingIds = (Array.isArray(items) ? items : []).map((i: any) => i?.listing_id).filter(Boolean);
        const { data: cartListings } = await admin.from('listings').select('currency').in('id', listingIds);
        if (!cartListings?.length || cartListings.some((l: any) => (l.currency || 'GHS') !== 'GHS')) {
            return json({ ok: false, error: 'use_stripe_checkout' }, 400);
        }
        if (!PAYSTACK_LIVE) return json({ ok: false, error: 'booking_opens_soon' }, 400);

        const secretKey = Deno.env.get('PAYSTACK_SECRET_KEY');
        if (!secretKey) return json({ ok: false, error: 'Paystack is not configured on the server yet.' }, 500);

        const paystackRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
            headers: { Authorization: `Bearer ${secretKey}` },
        });
        const paystack = await paystackRes.json();
        if (!paystackRes.ok || !paystack.status || paystack.data?.status !== 'success') {
            return json({ ok: false, error: 'payment_not_confirmed' }, 402);
        }

        const { data: placed, error: placeError } = await admin.rpc('place_paid_orders', {
            p_user: user.id,
            p_reference: reference,
            p_paid_pesewas: paystack.data.amount,
            p_items: items,
            p_promo: promo_code || null,
            p_method: payment_method || null,
            p_notes: notes || null,
        });
        if (placeError) return json({ ok: false, error: placeError.message }, 400);

        return json(placed);
    } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }, 500);
    }
});
