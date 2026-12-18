-- LOCKED HOST LOCATION
-- The hosting place is saved in full on the application at the moment the host applies, and can't be changed afterwards:
--   location_full          full address read from the map pin (house number, street, area, city, region, postcode, country)
--   location_typed         what they typed, for typed addresses
--   location_lat/lng       the exact coordinates they confirmed
--   location_method        'gps' or 'typed' (already existed)
--   location_confirmed_at  when they confirmed it
-- `location` itself now holds only the general area, because listing pages can show it before anyone books.
-- Only the applicant and admins can read applications, so the full address stays private.
-- Replaces protect_application_status from 20261215140000 (same rules, plus the location lock).

alter table public.cook_applications
  add column if not exists location_full text,
  add column if not exists location_typed text,
  add column if not exists location_lat double precision,
  add column if not exists location_lng double precision,
  add column if not exists location_confirmed_at timestamptz;

create or replace function public.protect_application_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.needs_attention := false;
    new.needs_attention_at := null;
  else
    -- Only admins decide; and the location they applied with is locked
    new.status := old.status;
    new.needs_attention := old.needs_attention;
    new.needs_attention_at := old.needs_attention_at;
    new.location := old.location;
    new.location_full := old.location_full;
    new.location_typed := old.location_typed;
    new.location_lat := old.location_lat;
    new.location_lng := old.location_lng;
    new.location_method := old.location_method;
    new.location_confirmed_at := old.location_confirmed_at;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
