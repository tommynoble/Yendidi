import { createClient } from 'npm:@supabase/supabase-js@2';
import { placeOrdersFromSession, verifyStripeSignature } from '../_shared/stripe.ts';

// Stripe tells us here when a payment went through. This is what makes a booking certain even if the guest closes the
// app before it comes back from Stripe's page. The signature is checked with STRIPE_WEBHOOK_SECRET (whsec_...), so only
// Stripe can call it. Deployed with --no-verify-jwt (Stripe has no Supabase login).
// Events to send from the Stripe dashboard: checkout.session.completed, checkout.session.async_payment_succeeded.
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

Deno.serve(async (req) => {
    if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });

    const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
    if (!secret) return new Response('webhook secret not set', { status: 500 });

    const payload = await req.text();
    const valid = await verifyStripeSignature(payload, req.headers.get('Stripe-Signature'), secret);
    if (!valid) return new Response('bad signature', { status: 400 });

    const event = JSON.parse(payload);
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const result = await placeOrdersFromSession(admin, event.data.object);
        // A passing hiccup: answer 500 so Stripe tries again later. Anything else is settled (booked, or refunded).
        if (result?.retry) return new Response(JSON.stringify(result), { status: 500 });
        return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
