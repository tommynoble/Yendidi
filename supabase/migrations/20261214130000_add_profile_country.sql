-- Step 2 of the Stripe + Paystack plan: each host has a country, which decides the currency their dinners are priced
-- in (the country list lives in the app, lib/countries.ts: GH -> GHS, US -> USD, GB -> GBP). Everyone today is in
-- Ghana, so existing profiles become GH. Nothing reads this column yet; the app will fill it in from the host's
-- kitchen address and copy the matching currency onto each new dinner.
alter table public.profiles
  add column if not exists country_code text not null default 'GH'
  check (country_code ~ '^[A-Z]{2}$');
