import { configForCurrency } from '@/lib/countries';

// Free launch is over: every seat is paid for. The server has the matching switch (the FREE_RESERVATIONS secret on the
// place-order function), which must be turned off too.
export const FREE_RESERVATIONS = false;

// Stripe's payment page for $ and £ events, for everyone.
export const STRIPE_CHECKOUT = true;

// Cedi (Ghana) events are paid through Paystack, which isn't live yet. Until it is, Ghana events show "Booking opens soon"
// and can't be booked (the server refuses them too, until its PAYSTACK_LIVE secret is "true"). Set to true when it's live.
export const PAYSTACK_LIVE = false;

// Can an event in this currency be booked right now?
export const bookingOpenFor = (currency?: string | null) =>
    configForCurrency(currency)?.checkout === 'stripe' ? STRIPE_CHECKOUT : PAYSTACK_LIVE;

export const BOOKING_OPENS_SOON_MESSAGE = "Booking for events in Ghana opens soon. You can save this event with the heart and we'll be ready for you.";
