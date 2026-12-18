-- CURRENCY ON DINNERS AND BOOKINGS
-- Step 1a of the Stripe + Paystack plan. YenDidii is opening outside Ghana, so a price is no longer always cedis.
-- Every dinner (listings) and every booking (orders) now says which currency its amounts are in, as a 3-letter
-- ISO 4217 code (GHS, USD, GBP, EUR, NGN, ...). Everything that exists today is cedis, so it all gets 'GHS'.
--
-- Nothing reads these columns yet: the app still shows ₵ and the place-order function still charges in cedis.
-- Later steps use them to show the right symbol and to send the payment to Paystack or Stripe.

alter table public.listings
  add column if not exists currency text not null default 'GHS'
  check (currency ~ '^[A-Z]{3}$');

alter table public.orders
  add column if not exists currency text not null default 'GHS'
  check (currency ~ '^[A-Z]{3}$');
