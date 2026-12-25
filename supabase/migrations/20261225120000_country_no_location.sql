-- People who never gave a location have no country. Until now every profile defaulted to 'GH' (from when everyone was
-- in Ghana), so guests anywhere showed as Ghana. The app now saves a guest's real country at sign-up when they allow
-- location; a host's country still comes from their kitchen address. Anything that reads country_code already treats
-- an empty one safely (prices fall back to GH for hosts, promo times fall back to UTC).
alter table public.profiles alter column country_code drop default;
alter table public.profiles alter column country_code drop not null;

-- Guests who never applied to host and have no saved location: clear the made-up 'GH'.
update public.profiles
set country_code = null
where cook_application_status is null
  and latitude is null
  and coalesce(trim(location), '') = '';
