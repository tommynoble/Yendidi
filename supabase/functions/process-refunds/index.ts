import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { stripeRequest } from '../_shared/stripe.ts';
import { planRefund, type RefundOrder } from '../_shared/refunds.ts';

// Sends queued refunds to the provider the guest paid with: Stripe (GBP/USD) or Paystack (GHS).
// The database queues a booking (refund_status = 'pending') when the host declines it, doesn't confirm it in time, or
// cancels the event. Before any money moves, every queued booking is checked again against the refund policy
// (_shared/refunds.ts): guest cancellations, no-shows, unpaid bookings and bookings already paid out to the host are
// never refunded automatically.
//
// Fired by a Database Webhook on orders/UPDATE (set up in the Supabase dashboard, like send-push), with the same
// x-webhook-secret header. Each call sends up to 10 queued refunds.
//
// Safety switch: nothing is sent unless the AUTO_REFUNDS secret is "true". While it's off, refunds stay queued.
// One payment can cover bookings with several hosts, so each booking refunds only its own amount.

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const AUTO_REFUNDS = Deno.env.get('AUTO_REFUNDS') === 'true';
const BATCH = 10;
const COLUMNS = 'id, status, cancellation_reason, payment_method, payment_status, payment_reference, currency, total, refund_amount, payout_id';

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

type Sent = { ok: true; refundId: string | null } | { ok: false; error: string };

// Stripe: the booking holds the Checkout Session id; the refund goes against that session's payment.
async function stripeRefund(orderId: string, sessionId: string, amountMinor: number): Promise<Sent> {
    try {
        const session = await stripeRequest('GET', `checkout/sessions/${encodeURIComponent(sessionId)}`);
        const paymentIntent = typeof session?.payment_intent === 'string' ? session.payment_intent : session?.payment_intent?.id;
        if (!paymentIntent) return { ok: false, error: 'Stripe has no payment for this checkout' };

        // Already refunded for this booking (e.g. a retry)? Then don't send it again.
        const existing = await stripeRequest('GET', 'refunds', { payment_intent: paymentIntent, limit: 100 });
        const done = (existing?.data || []).find((r: any) => r?.metadata?.booking_id === orderId && !['failed', 'canceled'].includes(r?.status));
        if (done) return { ok: true, refundId: done.id };

        const refund = await stripeRequest(
            'POST',
            'refunds',
            { payment_intent: paymentIntent, amount: amountMinor, reason: 'requested_by_customer', metadata: { booking_id: orderId } },
            { 'Idempotency-Key': `yendidii-refund-${orderId}` },
        );
        if (refund?.status === 'failed' || refund?.status === 'canceled') return { ok: false, error: `Stripe refund ${refund.status}` };
        return { ok: true, refundId: refund?.id ?? null };
    } catch (e) {
        return { ok: false, error: String((e as Error)?.message || e) };
    }
}

// Paystack: the booking holds the Paystack transaction reference.
async function paystackRefund(orderId: string, reference: string, amountMinor: number): Promise<Sent> {
    const secretKey = Deno.env.get('PAYSTACK_SECRET_KEY');
    if (!secretKey) return { ok: false, error: 'PAYSTACK_SECRET_KEY is not set' };
    const res = await fetch('https://api.paystack.co/refund', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction: reference, amount: amountMinor, merchant_note: `YenDidii booking ${orderId}: refunded under the host cancellation policy` }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.status) return { ok: false, error: String(body?.message || `Paystack HTTP ${res.status}`) };
    return { ok: true, refundId: body?.data?.id != null ? String(body.data.id) : null };
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

    // This moves money, so the secret is required (send-push allows it to be unset; this does not).
    const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
    if (!secret || req.headers.get('x-webhook-secret') !== secret) return json({ error: 'Unauthorized' }, 401);

    if (!AUTO_REFUNDS) {
        console.log('process-refunds: AUTO_REFUNDS is off, queued refunds left as they are');
        return json({ ok: true, skipped: 'AUTO_REFUNDS is off' });
    }

    const { data: queued, error } = await admin
        .from('orders')
        .select('id')
        .eq('refund_status', 'pending')
        .order('updated_at', { ascending: true })
        .limit(BATCH);
    if (error) return json({ ok: false, error: error.message }, 500);

    const results: { id: string; status: string; error?: string }[] = [];
    for (const { id } of queued || []) {
        // Claim it first, so two calls at the same moment can never refund the same booking twice
        const { data: claimed } = await admin
            .from('orders')
            .update({ refund_status: 'processing' })
            .eq('id', id)
            .eq('refund_status', 'pending')
            .select(COLUMNS)
            .maybeSingle();
        if (!claimed) continue;

        const plan = planRefund(claimed as RefundOrder);

        if (plan.action === 'skip') {
            if (plan.outcome === 'not_needed') {
                await admin.from('orders').update({ refund_status: 'not_needed', refund_amount: null, refund_error: null }).eq('id', id);
            } else if (plan.outcome === 'clear') {
                // Outside the policy (e.g. the guest cancelled): no refund, and the booking no longer shows one as coming
                await admin.from('orders').update({ refund_status: null, refund_amount: null, refund_error: plan.reason }).eq('id', id);
            } else {
                await admin.from('orders').update({ refund_status: 'failed', refund_error: plan.reason }).eq('id', id);
            }
            console.log(`refund skipped for booking ${id}: ${plan.reason}`);
            results.push({ id, status: `skipped:${plan.outcome}`, error: plan.reason });
            continue;
        }

        const r = plan.provider === 'stripe'
            ? await stripeRefund(id, plan.reference, plan.amountMinor)
            : await paystackRefund(id, plan.reference, plan.amountMinor);

        if (r.ok) {
            await admin.from('orders').update({
                refund_status: 'sent',
                refund_amount: plan.amountMinor / 100,
                refund_reference: r.refundId,
                refund_error: null,
                refunded_at: new Date().toISOString(),
            }).eq('id', id);
            console.log(`refund sent for booking ${id} (${plan.provider} refund ${r.refundId})`);
            results.push({ id, status: 'sent' });
        } else {
            // Left as failed for a person to look at: fix the cause, then set refund_status back to 'pending' to retry
            await admin.from('orders').update({ refund_status: 'failed', refund_error: r.error }).eq('id', id);
            console.error(`refund FAILED for booking ${id}: ${r.error}`);
            results.push({ id, status: 'failed', error: r.error });
        }
    }
    return json({ ok: true, results });
});
