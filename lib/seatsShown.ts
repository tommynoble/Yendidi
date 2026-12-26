import { formatPotCountdownShort } from '@/lib/countdown';

// What guests see about how full a table is. A nearly empty table puts people off ("3 of 20 seats" reads as "nobody
// wants this"), so guest screens never show the total or who is going, and show seats left only once 5 or fewer
// remain (then it nudges people to book). Hosts' own screens keep the real numbers.
export const SHOW_SEATS_LEFT_AT = 5;

/** True when "N seats left" should show: 1 to 5 seats left. A full table (0) is handled by each screen's own "Fully booked". */
export const showSeatsLeft = (left: number | null | undefined): boolean => typeof left === 'number' && left > 0 && left <= SHOW_SEATS_LEFT_AT;

/**
 * The orange badge on an event photo. Honest urgency instead of a bare countdown ("1d left"):
 * - 5 or fewer seats left → "Filling fast" (true: the table really is nearly full);
 * - under 2 days to go → "Booking closes soon" (true: seats close the night before);
 * - otherwise the countdown as before ("6d left").
 * It never says "filling fast" for a nearly empty table: that would be a false claim to guests.
 */
export function urgencyBadge(deadline: string | Date, left: number | null | undefined): string {
    if (showSeatsLeft(left)) return 'Filling fast';
    const target = typeof deadline === 'string' ? new Date(deadline) : deadline;
    if (target.getTime() - Date.now() < 2 * 86400000) return 'Booking closes soon';
    return formatPotCountdownShort(target);
}
