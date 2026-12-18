-- EVENT LOCATION, LOCKED AND PRIVATE
-- When a host posts an event they pick "At my home" (the address locked on their approved application) or "Somewhere
-- else" (they search the full address and confirm it on the map). The exact spot is kept here, not on the public
-- listings row:
--   listing_locations   the full address and exact coordinates. Readable only by the host, guests with a confirmed
--                       booking for that event, and admins.
--   listings.location_method  'home' or 'other', so the team can spot events away from the verified home.
-- The public listings row keeps the area name (location_text) and a point moved a little (150-350 m), so maps and
-- distances still work before booking without giving away the door.
create table if not exists public.listing_locations (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  host_id uuid not null references public.profiles(id) on delete cascade,
  location_full text not null,
  latitude double precision not null,
  longitude double precision not null,
  method text not null check (method in ('home', 'other')),
  confirmed_at timestamptz not null default now()
);
alter table public.listing_locations enable row level security;
drop policy if exists "Host, booked guests and admins can read the event location" on public.listing_locations;
create policy "Host, booked guests and admins can read the event location" on public.listing_locations for select using (
  host_id = auth.uid() or public.is_admin() or exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.listing_id = listing_locations.listing_id and o.user_id = auth.uid()
      and o.status in ('Accepted', 'Cooking', 'Ready', 'Completed')));
drop policy if exists "Hosts save the location of their own events" on public.listing_locations;
create policy "Hosts save the location of their own events" on public.listing_locations for insert with check (
  host_id = auth.uid() and exists (select 1 from public.listings l where l.id = listing_id and l.cook_id = auth.uid()));
drop policy if exists "Hosts update the location of their own events" on public.listing_locations;
create policy "Hosts update the location of their own events" on public.listing_locations for update using (host_id = auth.uid()) with check (
  host_id = auth.uid() and exists (select 1 from public.listings l where l.id = listing_id and l.cook_id = auth.uid()));
alter table public.listings add column if not exists location_method text;
alter table public.listings drop constraint if exists listings_location_method_check;
alter table public.listings add constraint listings_location_method_check check (location_method is null or location_method in ('home', 'other'));
notify pgrst, 'reload schema';
