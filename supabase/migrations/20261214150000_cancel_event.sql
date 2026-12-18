-- A HOST CANCELS AN EVENT
-- cancel_event(listing) does the whole thing in one go, so it can never half-happen:
--   1. checks the caller is the event's host, and that it hasn't happened or been cancelled already;
--   2. cancels every live booking on it (reason 'host_cancelled_event'). The guest is told by the existing push (send-push
--      reacts to any booking turning Cancelled) and sees it in their notifications;
--   3. queues a 100% refund for every paid booking (process-refunds sends it once AUTO_REFUNDS is on). A booking whose money
--      was already paid out to the host is left for a person to sort out, the same rule as a declined booking;
--   4. marks the event cancelled and archived (gone from guests and from the host's lists; guests who booked can still open it)
--      and frees its host day, so the host can schedule another.
-- Pausing (listings.is_active off) is the gentle alternative: it only stops new bookings.
-- Run after 20261214140000_pause_bookings.sql.

create or replace function public.cancel_event(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_listing public.listings%rowtype;
  v_cancelled int := 0;
  v_refunds int := 0;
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

  -- The server's own update: lets the cancel trigger keep our reason and refund instead of treating it as the app writing them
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
    from hit
    where o.id = hit.id
    returning o.refund_status
  )
  select count(*), count(*) filter (where refund_status = 'pending')
  into v_cancelled, v_refunds
  from done;

  -- After the bookings: their cancel trigger puts seats back and turns `available` on, so the event is closed last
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

  return jsonb_build_object('ok', true, 'cancelled_bookings', v_cancelled, 'refunds_queued', v_refunds);
end;
$$;

revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

notify pgrst, 'reload schema';
