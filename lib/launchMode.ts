import * as Updates from 'expo-updates';

// Launch mode: seats are reserved for free and the payment screen is skipped. The server has the matching switch (the FREE_RESERVATIONS
// secret on the place-order function), and both are turned off together when live payments are ready.
export const FREE_RESERVATIONS = true;

// Stripe checkout for £ and $ events (Ghana's cedi events stay on Paystack). While it is on, those events are paid for
// through Stripe's own payment page even during the free launch. For now it is on in development builds and the preview
// (phone-test) build only, so test phones can try Stripe's test cards while App Store / TestFlight guests (the
// production channel) keep reserving for free. Set to true to open it to everyone.
export const STRIPE_CHECKOUT = __DEV__ || Updates.channel === 'preview';
