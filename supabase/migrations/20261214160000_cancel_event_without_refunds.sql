-- CANCEL EVENT, WITHOUT REFUNDS (payments aren't live yet)
-- The live database doesn't have the refund columns from 20261210120000_expire_unanswered_bookings.sql, so the first
-- cancel_event failed ("column o.refund_status does not exist"). Refunds wait until payments are set up; until then a host
-- cancelling just cancels the bookings, tells the guests (push) and frees the host day.
-- Also makes sure two things checkout and this function rely on exist, whatever state the live database is in:
--   booking_closes_at() (the "booking closes the night before" rule checkout uses) and orders.cancellation_reason.
-- Safe to run more than once.

-- Same definition as in 20261210120000; creating it again changes nothing if it is already there.
create or replace function public.booking_closes_at(p_event timestamptz)
returns timestamptz
language sql
stable
as $$
  select (date_trunc('day', p_event at time zone 'Africa/Accra')) at time zone 'Africa/Accra'
$$;

alter table public.orders add column if not exists cancellation_reason text;

create or replace function public.cancel_event(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_listing public.listings%rowtype;
  v_cancelled int := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;

  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_listing.cook_id is distinct from auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not_your_event');
  end if;
  if v_listing.cancelled_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_cancelled');
  end if;
  if v_listing.order_deadline is not null and v_listing.order_deadline < now() then
    return jsonb_build_object('ok', false, 'error', 'already_happened');
  end if;

  -- The server's own update (if the cancel trigger exists, it keeps our reason instead of treating it as the app writing it)
  perform set_config('yendidii.system_update', 'on', true);

  with hit as (
    select distinct o.id
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    where oi.listing_id = p_listing_id
      and o.status in ('New', 'Accepted', 'Cooking', 'Ready')
  ),
  done as (
    update public.orders o
    set status = 'Cancelled',
        cancellation_reason = 'host_cancelled_event'
    from hit
    where o.id = hit.id
    returning o.id
  )
  select count(*) into v_cancelled from done;

  update public.listings
  set cancelled_at = now(),
      is_active = false,
      available = false,
      archived = true,
      session_id = null
  where id = p_listing_id;

  -- Free the host day (only if nothing else is on it)
  if v_listing.session_id is not null then
    delete from public.cook_sessions s
    where s.id = v_listing.session_id
      and s.cook_id = auth.uid()
      and not exists (select 1 from public.listings l where l.session_id = s.id);
  end if;

  return jsonb_build_object('ok', true, 'cancelled_bookings', v_cancelled);
end;
$$;

revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

notify pgrst, 'reload schema';
