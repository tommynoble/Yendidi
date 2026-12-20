-- AUTOMATIC REFUNDS, BY THE REFUND POLICY
-- The policy (Terms section 5, and the app's Cancellation policy):
--   - Seat bookings are final: a guest who cancels or doesn't turn up is not refunded.
--   - If the host declines the booking, doesn't confirm it in time, or cancels the event, the guest gets a full refund
--     through the provider they paid with.
-- This file makes the database queue exactly those refunds (refund_status = 'pending'). The process-refunds edge function
-- then checks each one against the same policy again and sends it to Stripe or Paystack (only once AUTO_REFUNDS is "true").
--
-- 1) The refund columns (already there on the live database; safe to run again)
-- 2) The booking-cancelled rule: why a booking was cancelled, whether it is refunded, seats back on sale. The app can never
--    write the refund or cancellation columns itself, so nobody can mark their own booking as refundable.
-- 3) A host cancelling their event queues a full refund for every paid booking (it didn't, since 20261214160000)
-- 4) The old free/test bookings from before real payments started are marked "nothing to refund", so they are never sent
--
-- Run in the Supabase SQL Editor. Safe to run more than once.

-- 1) Columns ----------------------------------------------------------------------------------------------------------------

alter table public.orders
  add column if not exists cancellation_reason text,
  add column if not exists refund_status text check (refund_status in ('not_needed', 'pending', 'processing', 'sent', 'failed')),
  add column if not exists refund_amount numeric,
  add column if not exists refund_reference text,
  add column if not exists refund_error text,
  add column if not exists refunded_at timestamptz;

create index if not exists orders_refund_pending_idx on public.orders (refund_status) where refund_status = 'pending';

-- 2) When a booking is cancelled (same as in 20261210120000_expire_unanswered_bookings.sql) ---------------------------------

create or replace function public.on_booking_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  -- The schedule, the SQL editor and the server's own functions (which mark themselves) are "system"; a person using the app is not
  v_system boolean := auth.uid() is null or current_setting('yendidii.system_update', true) = 'on';
  v_paid boolean;
begin
  -- The app can never write these itself: only this trigger and the server do.
  if not v_system then
    new.cancellation_reason := old.cancellation_reason;
    new.refund_status := old.refund_status;
    new.refund_amount := old.refund_amount;
    new.refund_reference := old.refund_reference;
    new.refund_error := old.refund_error;
    new.refunded_at := old.refunded_at;
  end if;

  if new.status = 'Cancelled' and old.status is distinct from 'Cancelled' then
    if new.cancellation_reason is null then
      new.cancellation_reason := case
        when not v_system and v_caller = old.cook_id then 'host_declined'
        when not v_system and v_caller = old.user_id then 'guest_cancelled'
        else 'cancelled'
      end;
    end if;

    -- 100% back when the host didn't take the booking (no reply, or declined) before the dinner happened and before any payout
    v_paid := coalesce(old.payment_method, '') <> 'free' and old.payment_status = 'success' and coalesce(old.total, 0) > 0;
    if new.refund_status is null then
      if not v_paid then
        new.refund_status := 'not_needed';
      elsif new.cancellation_reason in ('host_no_reply', 'host_declined')
            and old.status in ('New', 'Accepted', 'Cooking', 'Ready')
            and old.payout_id is null then
        new.refund_status := 'pending';
        new.refund_amount := old.total;
      end if;
      -- anything else (a guest cancelling, an admin cancelling) is left for a person to decide
    end if;

    -- The seats go back on sale
    update public.listings l
    set portions_available = l.portions_available + oi.quantity,
        available = true
    from public.order_items oi
    where oi.order_id = old.id
      and oi.listing_id = l.id
      and l.portions_available is not null;
  end if;

  return new;
end;
$$;

drop trigger if exists tr_on_booking_cancelled on public.orders;
create trigger tr_on_booking_cancelled
  before update on public.orders
  for each row execute function public.on_booking_cancelled();

-- 3) A host cancelling their event: every booking cancelled, paid ones refunded in full -------------------------------------
-- Same as 20261214160000_cancel_event_without_refunds.sql, plus the refund (exactly like admin_cancel_event).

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


-- 4) Old free/test bookings (made while bookings were free, before real payments on 2026-12-20): nothing to refund --------

update public.orders
set refund_status = 'not_needed', refund_amount = null
where id in ('bc83f008-41ed-449c-b508-6716366cc023', '1c9a169b-3d81-4400-9cfd-2ba1c5774eda', 'ca76d1f9-cc43-45a8-a3cf-4b8a91b0a7e7')
  and refund_status = 'pending';

notify pgrst, 'reload schema';
