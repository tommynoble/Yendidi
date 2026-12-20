// Run: deno test --allow-env supabase/functions/_shared/
import { assertEquals } from 'jsr:@std/assert@1';
import { planRefund, type RefundOrder } from './refunds.ts';

// A real Stripe booking the host cancelled: the guest is owed their money back
const base: RefundOrder = {
    id: '25936b55-a4b3-4d68-84a8-53610b540285',
    status: 'Cancelled',
    cancellation_reason: 'host_cancelled_event',
    payment_method: 'stripe',
    payment_status: 'success',
    payment_reference: 'cs_live_abc123',
    currency: 'GBP',
    total: 45,
    refund_amount: 45,
    payout_id: null,
};

Deno.test('host cancelled the event: full refund through Stripe', () => {
    assertEquals(planRefund(base), { action: 'refund', provider: 'stripe', amountMinor: 4500, reference: 'cs_live_abc123' });
});

Deno.test('host declined or did not confirm in time: full refund', () => {
    assertEquals(planRefund({ ...base, cancellation_reason: 'host_declined' }).action, 'refund');
    assertEquals(planRefund({ ...base, cancellation_reason: 'host_no_reply' }).action, 'refund');
});

Deno.test('guest cancelled: never refunded (bookings are final)', () => {
    const plan = planRefund({ ...base, cancellation_reason: 'guest_cancelled' });
    assertEquals(plan.action, 'skip');
});

Deno.test('any other or missing reason: never refunded automatically', () => {
    assertEquals(planRefund({ ...base, cancellation_reason: 'cancelled' }).action, 'skip');
    assertEquals(planRefund({ ...base, cancellation_reason: null }).action, 'skip');
});

Deno.test('booking not cancelled (completed, no-show, still on): never refunded', () => {
    assertEquals(planRefund({ ...base, status: 'Completed' }).action, 'skip');
    assertEquals(planRefund({ ...base, status: 'Accepted' }).action, 'skip');
});

Deno.test('nothing was paid (free, unpaid, zero): nothing to refund', () => {
    assertEquals(planRefund({ ...base, payment_method: 'free' }).action, 'skip');
    assertEquals(planRefund({ ...base, payment_status: 'pending' }).action, 'skip');
    assertEquals(planRefund({ ...base, total: 0, refund_amount: 0 }).action, 'skip');
});

Deno.test('host already paid out: left for a person', () => {
    assertEquals(planRefund({ ...base, payout_id: 'po_1' }).action, 'skip');
});

Deno.test('never refunds more than the booking cost', () => {
    assertEquals(planRefund({ ...base, refund_amount: 90 }), { action: 'refund', provider: 'stripe', amountMinor: 4500, reference: 'cs_live_abc123' });
});

Deno.test('pence are rounded, not lost: £12.345 -> 1235, £19.99 -> 1999', () => {
    assertEquals((planRefund({ ...base, total: 19.99, refund_amount: 19.99 }) as { amountMinor: number }).amountMinor, 1999);
    assertEquals((planRefund({ ...base, total: 12.345, refund_amount: null }) as { amountMinor: number }).amountMinor, 1235);
});

Deno.test('Ghana (GHS) bookings go to Paystack', () => {
    const plan = planRefund({ ...base, payment_method: 'card', payment_reference: 'ys_ref_1', currency: 'GHS', total: 120, refund_amount: 120 });
    assertEquals(plan, { action: 'refund', provider: 'paystack', amountMinor: 12000, reference: 'ys_ref_1' });
});

Deno.test('a Stripe booking is recognised by its checkout id even without the method', () => {
    assertEquals((planRefund({ ...base, payment_method: null }) as { provider: string }).provider, 'stripe');
});

Deno.test('no payment reference: cannot refund', () => {
    assertEquals(planRefund({ ...base, payment_reference: null }).action, 'skip');
});

// What happens to a booking that was queued but isn't refunded automatically
const outcome = (o: Partial<RefundOrder>) => (planRefund({ ...base, ...o }) as { outcome?: string }).outcome;

Deno.test('skipped bookings: unpaid -> not_needed, outside the policy -> clear, owed but blocked -> a person looks', () => {
    assertEquals(outcome({ payment_method: 'free' }), 'not_needed');
    assertEquals(outcome({ payment_status: 'pending' }), 'not_needed');
    assertEquals(outcome({ cancellation_reason: 'guest_cancelled' }), 'clear');
    assertEquals(outcome({ status: 'Completed' }), 'clear');
    assertEquals(outcome({ payout_id: 'po_1' }), 'needs_person');
    assertEquals(outcome({ payment_reference: null }), 'needs_person');
});
