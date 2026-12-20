-- UNCONFIRMED BOOKINGS EXPIRE, WITH A FULL REFUND
-- A host must accept a booking by the earlier of: 24 hours after it was made, or 11:59 PM the night before the event (in the
-- event's own local time). If they don't, the booking is cancelled ("host_no_reply"), its seats go back on sale (the
-- tr_on_booking_cancelled rule), a paid one is queued for a full refund, and process-refunds sends it (orders_process_refunds).
-- The guest and the host get a push (send-push already handles "host_no_reply").
--
-- This is the expiry from 20261210120000_expire_unanswered_bookings.sql, which was never installed on the live database,
-- with two changes:
--   1. "The night before" is worked out in the event's local time (the host's phone time zone, else the event's currency:
--      GBP London, USD New York, GHS Accra), not always Accra time.
--   2. Only bookings made from 2026-12-20 (when real payments started) expire. Older free/test bookings are never touched,
--      so none of them can be refunded.
-- The app already asks for this when someone opens their bookings (lib/completeBookings.ts), and a schedule runs it every
-- 15 minutes for everyone.
-- Run in the Supabase SQL Editor. Safe to run more than once.

alter table public.profiles add column if not exists timezone text;
alter table public.profiles add column if not exists country_code text;

-- The event's local time zone
create or replace function public.event_timezone(p_listing_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select z.name from pg_timezone_names z where z.name = p.timezone limit 1),
    case upper(coalesce(l.currency, '')) when 'GBP' then 'Europe/London' when 'USD' then 'America/New_York' when 'GHS' then 'Africa/Accra' end,
    case p.country_code when 'GB' then 'Europe/London' when 'US' then 'America/New_York' when 'GH' then 'Africa/Accra' end,
    'UTC')
  from public.listings l
  left join public.profiles p on p.id = l.cook_id
  where l.id = p_listing_id
$$;

-- When a booking expires if the host hasn't accepted it
create or replace function public.booking_reply_by(p_order_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select least(
    o.created_at + interval '24 hours',
    coalesce(
      (select (date_trunc('day', l.order_deadline at time zone public.event_timezone(l.id))) at time zone public.event_timezone(l.id)
       from public.order_items oi
       join public.listings l on l.id = oi.listing_id
       where oi.order_id = o.id and l.order_deadline is not null
       order by l.order_deadline
       limit 1),
      o.created_at + interval '24 hours'))
  from public.orders o
  where o.id = p_order_id
$$;

grant execute on function public.booking_reply_by(uuid) to authenticated;

-- Expire the bookings nobody accepted in time (the schedule: everyone's; the app: only the caller's own)
create or replace function public.expire_unanswered_bookings()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  -- The system's own update, so the cancel rule keeps the 'host_no_reply' reason and queues the refund
  perform set_config('yendidii.system_update', 'on', true);
  with due as (
    select o.id
    from public.orders o
    where o.status = 'New'
      and o.created_at >= '2026-12-20'
      and (auth.uid() is null or o.user_id = auth.uid() or o.cook_id = auth.uid())
      and public.booking_reply_by(o.id) <= now()
  )
  update public.orders o
  set status = 'Cancelled', cancellation_reason = 'host_no_reply'
  from due
  where o.id = due.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.expire_unanswered_bookings() from public;
grant execute on function public.expire_unanswered_bookings() to authenticated;

-- The schedule: every 15 minutes
create extension if not exists pg_cron with schema extensions;
select cron.unschedule('expire-unanswered-bookings')
where exists (select 1 from cron.job where jobname = 'expire-unanswered-bookings');
select cron.schedule('expire-unanswered-bookings', '*/15 * * * *', 'select public.expire_unanswered_bookings()');

notify pgrst, 'reload schema';

-- Check: bookings still waiting for their host, and when each one expires
select o.id, o.created_at, o.total, o.currency, o.payment_method, public.booking_reply_by(o.id) as expires_at,
       (select count(*) from cron.job where jobname = 'expire-unanswered-bookings') as schedule_on
from public.orders o
where o.status = 'New' and o.created_at >= '2026-12-20'
order by o.created_at;
