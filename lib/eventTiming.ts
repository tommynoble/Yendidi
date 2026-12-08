import { format } from 'date-fns';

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

// Still upcoming, but guests can't book: every seat is taken or the booking deadline has passed.
export function isBookingClosed(l: any): boolean {
  if (l?.portions_available === 0) return true;
  return !!l?.order_deadline && new Date(l.order_deadline).getTime() < Date.now();
}

// What guests see: past events removed, bookable events first, closed ones after them (order otherwise kept).
export function forGuests<T>(list: T[] | null | undefined): T[] {
  const upcoming = (list || []).filter((l) => !isPastEvent(l));
  return [...upcoming.filter((l) => !isBookingClosed(l)), ...upcoming.filter((l) => isBookingClosed(l))];
}
