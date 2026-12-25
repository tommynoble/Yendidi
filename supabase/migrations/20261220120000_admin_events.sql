-- ADMIN: HOST EVENTS (admin site, Events tab)
--  * admin_list_events: every event with its host, date, price and bookings.
--  * admin_cancel_event: calls an upcoming event off for the host, exactly like "Cancel event" in the app: every live booking
--    is cancelled (guests are told by the usual push) and every paid one gets a full refund queued; the host day is freed.
--  * admin_delete_event: takes an event down. Never booked -> deleted for good. Booked before -> hidden everywhere but kept,
--    so guests' booking history and payments stay intact. An upcoming event with live bookings must be cancelled first,
--    so nobody loses money without a refund.

create or replace function public.admin_list_events() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can see events'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.event_at desc nulls last) from (
    select l.id, l.title, l.image, l.price, l.currency, l.order_deadline as event_at, l.created_at,
      l.available, l.is_active, l.archived, l.cancelled_at, l.location_text,
      -- the host's own clock ("2026-12-27T15:00:00"), as the app shows it
      (select (s.session_date::text || 'T' || s.start_time::text) from public.cook_sessions s where s.id = l.session_id) as host_clock,
      l.cook_id as host_id, p.full_name as host_name, p.kitchen_name,
      (select count(distinct o.id) from public.orders o join public.order_items oi on oi.order_id = o.id
        where oi.listing_id = l.id and o.status in ('New', 'Accepted', 'Cooking', 'Ready')) as live_bookings,
      (select coalesce(sum(oi.quantity), 0) from public.orders o join public.order_items oi on oi.order_id = o.id
        where oi.listing_id = l.id and o.status in ('New', 'Accepted', 'Cooking', 'Ready')) as live_seats,
      (select count(distinct o.id) from public.orders o join public.order_items oi on oi.order_id = o.id
        where oi.listing_id = l.id) as all_bookings,
      (select count(distinct o.id) from public.orders o join public.order_items oi on oi.order_id = o.id
        where oi.listing_id = l.id and o.refund_status = 'pending') as refunds_waiting
    from public.listings l left join public.profiles p on p.id = l.cook_id
  ) t), '[]'::jsonb);
end $$;
revoke all on function public.admin_list_events() from public, anon;
grant execute on function public.admin_list_events() to authenticated;

create or replace function public.admin_cancel_event(p_listing_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
  v_cancelled int := 0;
  v_refunds int := 0;
begin
  if not public.is_admin() then raise exception 'Only admins can cancel events'; end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then raise exception 'Event not found'; end if;
  if v_listing.cancelled_at is not null then raise exception 'This event is already cancelled'; end if;
  if v_listing.order_deadline is not null and v_listing.order_deadline < now() then
    raise exception 'This event has already happened. Use Delete to take it down.';
  end if;

  -- Same as the host's cancel_event: the server's own update keeps our reason and refund
  perform set_config('yendidii.system_update', 'on', true);

  with hit as (
    select distinct o.id from public.orders o join public.order_items oi on oi.order_id = o.id
    where oi.listing_id = p_listing_id and o.status in ('New', 'Accepted', 'Cooking', 'Ready')
  ),
  done as (
    update public.orders o
    set status = 'Cancelled',
        cancellation_reason = 'host_cancelled_event',
        refund_status = case
          when not (coalesce(o.payment_method, '') <> 'free' and o.payment_status = 'success' and coalesce(o.total, 0) > 0) then 'not_needed'
          when o.payout_id is null then 'pending'
          else null -- already paid out to the host: a person decides
        end,
        refund_amount = case
          when coalesce(o.payment_method, '') <> 'free' and o.payment_status = 'success' and coalesce(o.total, 0) > 0 and o.payout_id is null
          then o.total
        end
    from hit where o.id = hit.id
    returning o.refund_status
  )
  select count(*), count(*) filter (where refund_status = 'pending') into v_cancelled, v_refunds from done;

  update public.listings
  set cancelled_at = now(), is_active = false, available = false, archived = true, session_id = null
  where id = p_listing_id;

  if v_listing.session_id is not null then
    delete from public.cook_sessions s
    where s.id = v_listing.session_id
      and not exists (select 1 from public.listings l where l.session_id = s.id);
  end if;

  return jsonb_build_object('ok', true, 'cancelled_bookings', v_cancelled, 'refunds_queued', v_refunds, 'currency', v_listing.currency);
end $$;
revoke all on function public.admin_cancel_event(uuid) from public, anon;
grant execute on function public.admin_cancel_event(uuid) to authenticated;

create or replace function public.admin_delete_event(p_listing_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_listing public.listings%rowtype;
  v_live int;
  v_ever int;
begin
  if not public.is_admin() then raise exception 'Only admins can delete events'; end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then raise exception 'Event not found'; end if;

  select count(distinct o.id) filter (where o.status in ('New', 'Accepted', 'Cooking', 'Ready')), count(distinct o.id)
    into v_live, v_ever
    from public.orders o join public.order_items oi on oi.order_id = o.id
    where oi.listing_id = p_listing_id;

  if v_live > 0 and (v_listing.order_deadline is null or v_listing.order_deadline > now()) then
    raise exception 'This event still has % live booking(s). Cancel it first so the guests are refunded.', v_live;
  end if;

  if v_ever = 0 then
    begin
      delete from public.listings where id = p_listing_id;
      if v_listing.session_id is not null then
        delete from public.cook_sessions s where s.id = v_listing.session_id
          and not exists (select 1 from public.listings l where l.session_id = s.id);
      end if;
      return jsonb_build_object('ok', true, 'deleted', true);
    exception when foreign_key_violation then
      null; -- something else still points at it: hide it instead (below)
    end;
  end if;

  -- Booked before: hide it from everyone (guests who booked can still open their booking), keep the records
  update public.listings
  set is_active = false, available = false, archived = true, session_id = null
  where id = p_listing_id;
  if v_listing.session_id is not null then
    delete from public.cook_sessions s where s.id = v_listing.session_id
      and not exists (select 1 from public.listings l where l.session_id = s.id);
  end if;
  return jsonb_build_object('ok', true, 'deleted', false, 'hidden', true);
end $$;
revoke all on function public.admin_delete_event(uuid) from public, anon;
grant execute on function public.admin_delete_event(uuid) to authenticated;

notify pgrst, 'reload schema';
