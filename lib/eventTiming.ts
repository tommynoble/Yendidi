import { format, startOfDay } from 'date-fns';

// Add to a listings select to get the event's host day: `.select(\`*, ${HOST_DAY_SELECT}\`)`.
export const HOST_DAY_SELECT = 'host_day:cook_sessions(session_date, start_time)';

// The day the event happens: its host day, or for older events without one, the day of its order deadline.
export function eventDay(l: any): string | null {
  if (l?.host_day?.session_date) return l.host_day.session_date;
  if (l?.order_deadline) return format(new Date(l.order_deadline), 'yyyy-MM-dd');
  return null;
}

// Past once the event's day is over. An event happening today is not past yet.
export function isPastEvent(l: any): boolean {
  const day = eventDay(l);
  return !!day && day < format(new Date(), 'yyyy-MM-dd');
}

// Booking closes at 11:59 PM the night before the dinner: hosts shop and prep the night before, so no booking on the day itself.
// Same rule as booking_closes_at() in the database, which refuses a late booking at checkout too.
export function bookingClosesAt(orderDeadline: string | null | undefined): Date | null {
  if (!orderDeadline) return null;
  const d = new Date(orderDeadline);
  return isNaN(d.getTime()) ? null : startOfDay(d);
}

// The host paused new bookings ("Taking bookings" off). Guests already booked keep their seats.
export function isPaused(l: any): boolean {
  return l?.is_active === false;
}

// The host cancelled the event: every booking was cancelled and refunded.
export function isCancelledEvent(l: any): boolean {
  return !!l?.cancelled_at;
}

// Still upcoming, but guests can't book: paused, cancelled, every seat is taken, or booking has closed (the night before).
export function isBookingClosed(l: any): boolean {
  if (isPaused(l) || isCancelledEvent(l)) return true;
  if (l?.portions_available === 0) return true;
  const closes = bookingClosesAt(l?.order_deadline);
  return !!closes && closes.getTime() <= Date.now();
}

// What guests see: past, paused and cancelled events removed, bookable events first, closed ones after them (order otherwise kept).
export function forGuests<T>(list: T[] | null | undefined): T[] {
  const upcoming = (list || []).filter((l) => !isPastEvent(l) && !isPaused(l) && !isCancelledEvent(l));
  return [...upcoming.filter((l) => !isBookingClosed(l)), ...upcoming.filter((l) => isBookingClosed(l))];
}
