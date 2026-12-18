-- BOOKINGS FINISH BY THEMSELVES
-- Before: a booking only reached "Completed" when the host tapped through Start cooking, Mark ready and Complete for every
-- guest. Hosts forget on the night, so guests never got the "How was it?" reminder, hosts got no reviews and payouts waited.
-- Now: the host only accepts. A confirmed booking is marked Completed by itself 4 hours after the gathering starts.
-- The host can still finish it early (after the start), or mark a guest who never came as a no-show.
--
-- A no-show booking still completes (the seat was held and paid for, so the host's payout is not affected), but the guest
-- gets no loyalty points, no "tables joined" count and is not asked to review.
--
-- Run this AFTER 20261208120000_host_public_stats.sql and 20261208130000_guest_public_stats.sql (it updates both).
-- Part 5 (the schedule) needs the pg_cron extension. If that part fails, turn on pg_cron in
-- Database > Extensions and run part 5 again. Until then the app still completes bookings whenever the guest or host opens it.

-- 1) The no-show mark --------------------------------------------------------------------------------------------------------

alter table public.orders add column if not exists no_show boolean not null default false;

-- Only the host of the booking, only from the start of the gathering until it completes. Stops a host marking guests as
-- no-shows days later to keep them from reviewing, and stops a guest clearing the mark themselves.
-- (auth.uid() is null for the scheduled job and the SQL editor, which may change anything.)
create or replace function public.guard_no_show()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz;
begin
  if new.no_show is not distinct from old.no_show or auth.uid() is null then
    return new;
  end if;
  if auth.uid() is distinct from old.cook_id then
    raise exception 'Only the host can mark a no-show';
  end if;
  if old.status not in ('Accepted', 'Cooking', 'Ready') then
    raise exception 'This booking is already finished';
  end if;
  select min(l.order_deadline) into v_start
  from public.order_items oi join public.listings l on l.id = oi.listing_id
  where oi.order_id = old.id;
  if v_start is null or now() < v_start then
    raise exception 'You can mark a no-show once the gathering has started';
  end if;
  return new;
end;
$$;

drop trigger if exists tr_guard_no_show on public.orders;
create trigger tr_guard_no_show
  before update of no_show on public.orders
  for each row execute function public.guard_no_show();

-- 2) Finish bookings whose gathering is over ---------------------------------------------------------------------------------
-- Run by the schedule (every 15 minutes, all bookings) and by the app when a guest or host opens their bookings (only theirs,
-- so it works even before the schedule is on). Returns how many bookings it finished.

create or replace function public.complete_finished_bookings()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  with finished as (
    select o.id
    from public.orders o
    where o.status in ('Accepted', 'Cooking', 'Ready')
      and (auth.uid() is null or o.user_id = auth.uid() or o.cook_id = auth.uid())
      and (
        select min(l.order_deadline)
        from public.order_items oi join public.listings l on l.id = oi.listing_id
        where oi.order_id = o.id
      ) < now() - interval '4 hours'
  )
  update public.orders o
  set status = 'Completed'
  from finished f
  where o.id = f.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.complete_finished_bookings() from public;
grant execute on function public.complete_finished_bookings() to authenticated;

-- 3) Loyalty points: not for a no-show -----------------------------------------------------------------------------------------

create or replace function public.award_loyalty_points()
returns trigger as $$
begin
  if new.status = 'Completed' and old.status is distinct from 'Completed' and not coalesce(new.no_show, false) then
    update public.profiles
    set loyalty_points = loyalty_points + floor(new.total)::int
    where id = new.user_id;
  end if;
  return new;
end;
$$ language plpgsql security definer;

-- 4) Public numbers: a no-show is not a table joined or a guest hosted -------------------------------------------------------

create or replace function public.host_public_stats(p_cook_id uuid)
returns table (bookings_done int, guests_hosted int)
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct o.id)::int as bookings_done,
         coalesce(sum(oi.quantity), 0)::int as guests_hosted
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.cook_id = p_cook_id
    and o.status = 'Completed'
    and o.payment_status = 'success'
    and not o.no_show
$$;

revoke all on function public.host_public_stats(uuid) from public;
grant execute on function public.host_public_stats(uuid) to anon, authenticated;

create or replace function public.guest_public_stats(p_user_id uuid)
returns table (tables_joined int, reviews_written int)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*)::int from public.orders o
      where o.user_id = p_user_id
        and o.status = 'Completed'
        and o.payment_status = 'success'
        and not o.no_show) as tables_joined,
    (select count(*)::int from public.reviews r
      where r.user_id = p_user_id) as reviews_written
$$;

revoke all on function public.guest_public_stats(uuid) from public;
grant execute on function public.guest_public_stats(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

-- 5) The schedule: every 15 minutes --------------------------------------------------------------------------------------------

create extension if not exists pg_cron with schema extensions;

select cron.unschedule('complete-finished-bookings')
where exists (select 1 from cron.job where jobname = 'complete-finished-bookings');

select cron.schedule('complete-finished-bookings', '*/15 * * * *', 'select public.complete_finished_bookings()');
