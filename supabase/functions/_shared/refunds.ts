// YenDidii's refund policy, as the Terms (section 5) and the app's Cancellation policy say it:
//   - Seat bookings are final. A guest who cancels or doesn't turn up is NOT refunded.
//   - If the host declines the booking, doesn't confirm it in time, or cancels the event, the guest gets a FULL refund
//     through the payment provider they paid with (Stripe for GBP/USD, Paystack for GHS).
// process-refunds checks every queued refund against these rules before any money moves, so even a booking marked
// "pending" by mistake is never refunded outside the policy.

import { STRIPE_CURRENCIES } from './stripe.ts';

// The only reasons a booking is refunded automatically
export const REFUNDABLE_REASONS = ['host_declined', 'host_no_reply', 'host_cancelled_event'];

export type RefundOrder = {
    id: string;
    status: string | null;
    cancellation_reason: string | null;
    payment_method: string | null;
    payment_status: string | null;
    payment_reference: string | null;
    currency: string | null;
    total: number | null;
    refund_amount: number | null;
    payout_id: string | null;
};

export type RefundPlan =
    | { action: 'refund'; provider: 'stripe' | 'paystack'; amountMinor: number; reference: string }
    // not_needed: nothing was paid. clear: not refunded under the policy, so the "owed" mark is removed.
    // needs_person: the guest is owed money but it can't be sent automatically (e.g. the host was already paid).
    | { action: 'skip'; outcome: 'not_needed' | 'clear' | 'needs_person'; reason: string };

const isStripe = (o: RefundOrder) =>
    o.payment_method === 'stripe' || (o.payment_reference ?? '').startsWith('cs_') || STRIPE_CURRENCIES.includes((o.currency ?? '').toUpperCase());

// Pounds/dollars/cedis to pence/cents/pesewas, without losing a penny to floating point (12.345 -> 1235)
const toMinor = (amount: number) => Math.round(Number((amount * 100).toFixed(6)));

export function planRefund(o: RefundOrder): RefundPlan {
    if (o.status !== 'Cancelled') return { action: 'skip', outcome: 'clear', reason: 'Booking is not cancelled' };
    if (!REFUNDABLE_REASONS.includes(o.cancellation_reason ?? '')) {
        return { action: 'skip', outcome: 'clear', reason: `Not refunded under the policy (cancelled because: ${o.cancellation_reason ?? 'unknown'})` };
    }
    const total = Number(o.total ?? 0);
    if (o.payment_method === 'free' || o.payment_status !== 'success' || !(total > 0)) return { action: 'skip', outcome: 'not_needed', reason: 'Nothing was paid' };
    if (o.payout_id) return { action: 'skip', outcome: 'needs_person', reason: 'The host was already paid for this booking' };
    if (!o.payment_reference) return { action: 'skip', outcome: 'needs_person', reason: 'No payment reference on this booking' };

    // A full refund is what this booking cost, never more (one payment can cover bookings with several hosts)
    const asked = Number(o.refund_amount ?? total);
    const amount = Math.min(asked > 0 ? asked : total, total);
    return { action: 'refund', provider: isStripe(o) ? 'stripe' : 'paystack', amountMinor: toMinor(amount), reference: o.payment_reference };
}
