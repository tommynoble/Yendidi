-- "ALMOST FULL" AND "NEW NEAR YOU" PUSHES
-- Two pushes that bring people back to book, without feeling like spam:
--   almost_full     someone watching (hearted) an event hears when it drops to 3 seats or fewer. Once per event.
--   nearby_weekly   Thursday around 6 PM their time: "3 new tables near you this week". Only for people who turned on
--                   "Tips & new tables" (Apple only allows promotional pushes with an explicit opt-in), and only when
--                   something new was actually posted within 25 km.
-- Rules for both: never between 9 PM and 9 AM in the person's own time, and at most 2 of these a week per person.
--
-- New pieces:
--   profiles.promo_push        the opt-in ("Tips & new tables"), off until the person turns it on
--   profiles.timezone          their phone's time zone, saved by the app ("America/New_York"), for quiet hours
--   profiles.last_active_at    when they last opened the app (for a later "we miss you" push)
--   watched_listings           the events someone hearted. Until now these were only on the phone.
--   promo_pushes               one row per push to send. Its trigger calls the send-push function, like event_reminders.
-- Run once in the SQL editor.
alter table public.profiles add column if not exists promo_push boolean not null default false;
alter table public.profiles add column if not exists timezone text;
alter table public.profiles add column if not exists last_active_at timestamptz;
create table if not exists public.watched_listings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);
alter table public.watched_listings enable row level security;
drop policy if exists "People see their own watched events" on public.watched_listings;
create policy "People see their own watched events" on public.watched_listings for select using (user_id = auth.uid());
drop policy if exists "People watch events" on public.watched_listings;
create policy "People watch events" on public.watched_listings for insert with check (user_id = auth.uid());
drop policy if exists "People stop watching events" on public.watched_listings;
create policy "People stop watching events" on public.watched_listings for delete using (user_id = auth.uid());
create table if not exists public.promo_pushes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('almost_full', 'nearby_weekly')),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid references public.listings(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.promo_pushes enable row level security;
create index if not exists promo_pushes_user_recent on public.promo_pushes (user_id, created_at desc);
drop trigger if exists push_promo_pushes on public.promo_pushes;
create trigger push_promo_pushes after insert on public.promo_pushes for each row execute function public.notify_send_push();
-- A person's time zone: the one their phone saved, else their country's main one. A bad value never breaks the job.
create or replace function public.person_timezone(p_timezone text, p_country text) returns text language sql stable as $$
  select coalesce(
    (select name from pg_timezone_names where name = p_timezone limit 1),
    case p_country when 'GH' then 'Africa/Accra' when 'US' then 'America/New_York' when 'GB' then 'Europe/London' else 'UTC' end);
$$;
create or replace function public.queue_promo_pushes() returns void language plpgsql security definer set search_path = public as $$
begin
  -- Almost full: a watched event with 1 to 3 seats left that still takes bookings (it closes the night before).
  insert into public.promo_pushes (kind, user_id, listing_id, payload, dedupe_key)
  select 'almost_full', w.user_id, l.id, jsonb_build_object('seats_left', l.portions_available), 'almost_full:' || l.id || ':' || w.user_id
  from public.watched_listings w
  join public.listings l on l.id = w.listing_id
  join public.profiles p on p.id = w.user_id
  where l.portions_available between 1 and 3
    and l.cancelled_at is null and l.is_active is not false and l.available is not false
    and l.order_deadline > now() + interval '12 hours'
    and l.cook_id <> w.user_id
    and not exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
                    where oi.listing_id = l.id and o.user_id = w.user_id and o.status in ('New', 'Accepted', 'Cooking', 'Ready'))
    and extract(hour from now() at time zone public.person_timezone(p.timezone, p.country_code)) between 9 and 20
    and (select count(*) from public.promo_pushes x where x.user_id = w.user_id and x.created_at > now() - interval '7 days') < 2
  on conflict (dedupe_key) do nothing;
  -- New near you: Thursday 6-7 PM in their own time, opted in, with a saved location and something new within 25 km.
  insert into public.promo_pushes (kind, user_id, listing_id, payload, dedupe_key)
  select 'nearby_weekly', p.id, n.first_id,
         jsonb_build_object('count', n.how_many, 'first_title', n.first_title),
         'nearby_weekly:' || p.id || ':' || to_char(now() at time zone public.person_timezone(p.timezone, p.country_code), 'IYYY-IW')
  from public.profiles p
  cross join lateral (
    select count(*) as how_many,
           (array_agg(l.id order by l.order_deadline))[1] as first_id,
           (array_agg(l.title order by l.order_deadline))[1] as first_title
    from public.listings l
    where l.created_at > now() - interval '7 days'
      and l.order_deadline > now() + interval '12 hours'
      and l.cancelled_at is null and l.is_active is not false and l.available is not false
      and coalesce(l.portions_available, 0) > 0
      and l.cook_id <> p.id
      and l.latitude is not null and l.longitude is not null
      and 6371 * 2 * asin(sqrt(power(sin(radians(l.latitude - p.latitude) / 2), 2)
          + cos(radians(p.latitude)) * cos(radians(l.latitude)) * power(sin(radians(l.longitude - p.longitude) / 2), 2))) <= 25
  ) n
  where p.promo_push
    and p.latitude is not null and p.longitude is not null
    and n.how_many > 0
    and extract(isodow from now() at time zone public.person_timezone(p.timezone, p.country_code)) = 4
    and extract(hour from now() at time zone public.person_timezone(p.timezone, p.country_code)) = 18
    and (select count(*) from public.promo_pushes x where x.user_id = p.id and x.created_at > now() - interval '7 days') < 2
  on conflict (dedupe_key) do nothing;
end;
$$;
revoke all on function public.queue_promo_pushes() from public, anon, authenticated;
select cron.schedule('queue-promo-pushes', '*/15 * * * *', 'select public.queue_promo_pushes()');
notify pgrst, 'reload schema';
