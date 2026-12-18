-- EVENT REMINDERS (push now, email later)
-- Every 15 minutes queue_event_reminders() writes a row into event_reminders for each reminder that is due:
--   guest_24h / guest_3h  one per confirmed booking, about 24 hours and 3 hours before the event
--   host_24h  / host_3h   one per event that has at least one confirmed booking
-- A Database Webhook on event_reminders INSERT calls the send-push function, which writes and sends the message (the
-- same way orders and messages already work). dedupe_key is unique, so nobody ever gets the same reminder twice.
-- Rules:
--   * only confirmed bookings (Accepted, Cooking, Ready) on events that aren't cancelled
--   * no 24-hour reminder for a booking made less than a day before (they've just been confirmed), and no 3-hour one
--     for a booking made in the last 3 hours
--   * the 24-hour one is skipped once the event is under 3 hours away, so the two never arrive together
-- The table has row level security on and no policies: only the job and the push function (service role) touch it.
-- Run once in the SQL editor, then add the webhook, then run 20261218100100_event_reminders_schedule.sql to start the job.
-- (Starting the job before the webhook exists would queue reminders nobody sends, and they would never be retried.)
create table if not exists public.event_reminders (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('guest_24h', 'guest_3h', 'host_24h', 'host_3h')),
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.event_reminders enable row level security;
create or replace function public.queue_event_reminders() returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.event_reminders (kind, user_id, listing_id, order_id, dedupe_key)
  select distinct on (o.id, k.kind) k.kind, o.user_id, l.id, o.id, k.kind || ':' || o.id
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  join public.listings l on l.id = oi.listing_id
  cross join (values ('guest_24h', interval '24 hours'), ('guest_3h', interval '3 hours')) as k(kind, lead_time)
  where o.status in ('Accepted', 'Cooking', 'Ready')
    and l.cancelled_at is null
    and l.order_deadline > now()
    and l.order_deadline <= now() + k.lead_time
    and (k.kind = 'guest_3h' or l.order_deadline > now() + interval '3 hours')
    and o.created_at < l.order_deadline - k.lead_time
  on conflict (dedupe_key) do nothing;
  insert into public.event_reminders (kind, user_id, listing_id, order_id, dedupe_key)
  select k.kind, l.cook_id, l.id, null, k.kind || ':' || l.id
  from public.listings l
  cross join (values ('host_24h', interval '24 hours'), ('host_3h', interval '3 hours')) as k(kind, lead_time)
  where l.cancelled_at is null
    and l.order_deadline > now()
    and l.order_deadline <= now() + k.lead_time
    and (k.kind = 'host_3h' or l.order_deadline > now() + interval '3 hours')
    and exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
                where oi.listing_id = l.id and o.status in ('Accepted', 'Cooking', 'Ready'))
  on conflict (dedupe_key) do nothing;
end;
$$;
revoke all on function public.queue_event_reminders() from public, anon, authenticated;
