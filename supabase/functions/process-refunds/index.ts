import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

// Sends queued refunds to Paystack. A booking is queued (refund_status = 'pending') by the database when the host didn't accept
// it in time or declined it (see supabase/migrations/20261210120000_expire_unanswered_bookings.sql). This function never decides
// WHO is refunded, only sends what the database queued.
//
// Fired by a Database Webhook on orders/UPDATE (set up in the Supabase dashboard, like send-push), with the same
// x-webhook-secret header. Each call sends up to 10 queued refunds.
//
// Safety switch: nothing is sent to Paystack unless the AUTO_REFUNDS secret is "true". While it's off, refunds stay queued.
// One Paystack payment can cover bookings with several hosts, so each booking refunds only its own amount (a partial refund).

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const AUTO_REFUNDS = Deno.env.get('AUTO_REFUNDS') === 'true';
const BATCH = 10;

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function sendRefund(order: { id: string; payment_reference: string | null; refund_amount: number | null; total: number | null }, secretKey: string) {
    const amount = Number(order.refund_amount ?? order.total ?? 0);
    if (!order.payment_reference) return { ok: false, error: 'No Paystack reference on this booking' };
    if (!(amount > 0)) return { ok: false, error: 'Nothing to refund' };

    const res = await fetch('https://api.paystack.co/refund', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            transaction: order.payment_reference,
            amount: Math.round(amount * 100), // pesewas
            merchant_note: `YenDidii booking ${order.id}: host did not take the booking`,
        }),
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
    const secretKey = Deno.env.get('PAYSTACK_SECRET_KEY');
    if (!secretKey) return json({ ok: false, error: 'PAYSTACK_SECRET_KEY is not set' }, 500);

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
            .select('id, payment_reference, refund_amount, total')
            .maybeSingle();
        if (!claimed) continue;

        const r = await sendRefund(claimed as any, secretKey);
        if (r.ok) {
            await admin.from('orders').update({ refund_status: 'sent', refund_reference: r.refundId, refund_error: null, refunded_at: new Date().toISOString() }).eq('id', id);
            console.log(`refund sent for booking ${id} (Paystack refund ${r.refundId})`);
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
