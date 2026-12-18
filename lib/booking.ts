import { formatMoney } from '@/lib/money';
import { differenceInCalendarDays, differenceInHours, differenceInMinutes, format, isSameDay, startOfDay } from 'date-fns';

// A booking in YenDidii is a seat at a gathering on a day and time (the listing's order_deadline), not a take-away order.
// So "Ready" can't always mean "come now": the host may mark things ready days before the gathering. These helpers decide what
// the guest should be told, the way a reservation page does: confirmed until the day, "head over" only when it's time.

// Within this long of the start (or after it), a ready table means come now.
export const COME_NOW_WITHIN_HOURS = 3;

export function parseEventAt(raw?: string | null): Date | null {
    if (!raw) return null;
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
}

// The earliest gathering time among an order's items (most orders have one).
export function earliestEventAt(items: { listings?: { order_deadline?: string | null } | null }[] | null | undefined): Date | null {
    const times = (items || [])
        .map((i) => parseEventAt(i.listings?.order_deadline))
        .filter((d): d is Date => !!d)
        .sort((a, b) => a.getTime() - b.getTime());
    return times[0] ?? null;
}

export function bookingTiming(eventAt: Date | null, now: Date = new Date()) {
    if (!eventAt) return { scheduled: false, isFuture: false, comeNow: true };
    const msUntil = eventAt.getTime() - now.getTime();
    return { scheduled: true, isFuture: msUntil > 0, comeNow: msUntil <= COME_NOW_WITHIN_HOURS * 60 * 60 * 1000 };
}

// A booking's steps: Placed (New) -> Confirmed (Accepted, the host's one tap) -> Doors open (by the clock, from a few hours
// before the start) -> Completed (by itself, AUTO_COMPLETE_AFTER_HOURS after the start; see complete_finished_bookings in
// supabase/migrations/20261209120000_auto_complete_bookings.sql). Older bookings may still say Cooking or Ready: they count as confirmed.
export const CONFIRMED_STATUSES = ['Accepted', 'Cooking', 'Ready'];
export const AUTO_COMPLETE_AFTER_HOURS = 4;

// What the guest sees: 'Accepted' (confirmed) until close to the start, then 'Ready' (doors open). Never set by the host any more.
export function displayStatusFor(status: string, eventAt: Date | null, now: Date = new Date()): string {
    if (!CONFIRMED_STATUSES.includes(status)) return status;
    const t = bookingTiming(eventAt, now);
    return t.scheduled && t.comeNow ? 'Ready' : 'Accepted';
}

// Doors are open: a confirmed booking, from COME_NOW_WITHIN_HOURS before the start until it completes.
export const tableReadyNow = (status: string, eventAt: Date | null, now: Date = new Date()) =>
    displayStatusFor(status, eventAt, now) === 'Ready';

// The gathering has started, so the host can finish the booking early or mark a guest as a no-show.
export const hasStarted = (eventAt: Date | null, now: Date = new Date()) => !!eventAt && eventAt.getTime() <= now.getTime();

// The host must accept a request by this time, or it expires and the guest is refunded: 24 hours after it was made, or 11:59 PM
// the night before the dinner, whichever is first. Same rule as booking_reply_by() in the database.
export function replyBy(createdAt: string | Date, eventAt: Date | null): Date {
    const dayAfter = new Date(new Date(createdAt).getTime() + 24 * 60 * 60 * 1000);
    if (!eventAt) return dayAfter;
    const closes = startOfDay(eventAt);
    return closes.getTime() < dayAfter.getTime() ? closes : dayAfter;
}

// "by 11:59 PM tonight", "by 3:15 PM tomorrow", "by 11:59 PM Fri, Dec 19". startOfDay is midnight, so show the minute before it.
export function replyByLabel(d: Date, now: Date = new Date()): string {
    const shown = d.getHours() === 0 && d.getMinutes() === 0 ? new Date(d.getTime() - 60 * 1000) : d;
    const day = differenceInCalendarDays(shown, now);
    return `${format(shown, 'h:mm a')} ${day <= 0 ? 'today' : day === 1 ? 'tomorrow' : format(shown, 'EEE, MMM d')}`;
}

// Why a booking was cancelled, in the guest's words (the server sets the reason).
export function cancelReasonLabel(reason?: string | null): string {
    if (reason === 'host_no_reply') return 'Expired';
    if (reason === 'host_declined') return 'Declined';
    if (reason === 'host_cancelled_event') return 'Event cancelled';
    return 'Cancelled';
}

// What happened to the money for a cancelled booking, or null when there's nothing to say.
export function refundLine(refundStatus?: string | null, amount?: number | null, currency?: string | null): string | null {
    const cedis = formatMoney(amount || 0, currency, 2);
    switch (refundStatus) {
        case 'pending':
        case 'processing': return `Full refund of ${cedis} on its way`;
        case 'sent': return `Full refund of ${cedis} sent. It can take a few days to show.`;
        case 'failed': return `Refund of ${cedis} delayed. We're on it.`;
        case 'not_needed': return 'Free reservation, nothing was charged';
        default: return null;
    }
}

// When a confirmed booking completes by itself.
export const autoCompletesAt = (eventAt: Date) => new Date(eventAt.getTime() + AUTO_COMPLETE_AFTER_HOURS * 60 * 60 * 1000);

export const formatEventDate = (d: Date) => format(d, 'EEEE, d MMM');      // Saturday, 15 Nov
export const formatEventTime = (d: Date) => format(d, 'h:mm a');          // 7:00 PM
export const formatEventShort = (d: Date) => format(d, 'EEE, MMM d • h:mm a'); // Sat, Nov 15 • 7:00 PM (same as the host's list)
export const formatEventSentence = (d: Date) => `${format(d, 'EEE d MMM')} at ${format(d, 'h:mm a')}`; // Sat 15 Nov at 7:00 PM

// "In 4 days", "Tomorrow", "In 3 hours", "Happening now".
export function countdownLabel(eventAt: Date, now: Date = new Date()): string {
    if (eventAt.getTime() <= now.getTime()) return 'Happening now';
    if (isSameDay(eventAt, now)) {
        const hours = differenceInHours(eventAt, now);
        if (hours >= 1) return `In ${hours} hour${hours === 1 ? '' : 's'}`;
        const minutes = Math.max(1, differenceInMinutes(eventAt, now));
        return `In ${minutes} minute${minutes === 1 ? '' : 's'}`;
    }
    const days = differenceInCalendarDays(eventAt, now);
    return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

export const formatEventHero = (d: Date) => `${format(d, 'EEE d MMM')} · ${format(d, 'h:mm a')}`; // Fri 6 Nov · 8:00 PM
