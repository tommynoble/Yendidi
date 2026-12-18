-- UNANSWERED BOOKINGS EXPIRE, AND THE GUEST GETS A FULL REFUND
-- 1. Booking closes at 11:59 PM the night before the dinner (Accra time). Hosts shop and prep the night before, so a guest
--    can no longer book on the day itself. The server refuses it too (checkout says "booking_closed").
-- 2. A host has until the earlier of: 24 hours after the booking, or 11:59 PM the night before the dinner, to accept.
--    If they don't, the booking expires: it is cancelled ("host_no_reply"), the seats go back on sale, and a paid booking is
--    queued for a 100% refund. The guest wakes up on dinner day knowing for sure whether they have a seat.
-- 3. A host declining a booking queues the same 100% refund (and puts the seats back), instead of "not refunded automatically".
-- 4. Refunds are sent to Paystack by the process-refunds edge function. It does nothing until its AUTO_REFUNDS secret is
--    "true", so no money moves until you switch it on. Free reservations are never refunded (nothing was paid).
--
-- Only the server decides refunds: the app can't set or change the refund or cancellation columns itself.
-- Run after 20261209120000_auto_complete_bookings.sql. Part 7 (the schedule) needs pg_cron, like that file.

-- 1) New columns on a booking ----------------------------------------------------------------------------------------------

alter table public.orders
  add column if not exists cancellation_reason text,   -- host_no_reply | host_declined | guest_cancelled | cancelled
  add column if not exists refund_status text check (refund_status in ('not_needed', 'pending', 'processing', 'sent', 'failed')),
  add column if not exists refund_amount numeric,       -- cedis
  add column if not exists refund_reference text,       -- Paystack's refund id
  add column if not exists refund_error text,
  add column if not exists refunded_at timestamptz;

create index if not exists orders_refund_pending_idx on public.orders (refund_status) where refund_status = 'pending';
create index if not exists orders_new_idx on public.orders (status) where status = 'New';

-- 2) The two times everything hangs on ----------------------------------------------------------------------------------------

-- When booking closes: the start of the dinner's day in Accra (so 11:59 PM the night before is the last minute to book).
create or replace function public.booking_closes_at(p_event timestamptz)
returns timestamptz
language sql
stable
as $$
  select (date_trunc('day', p_event at time zone 'Africa/Accra')) at time zone 'Africa/Accra'
$$;

-- When a booking expires if the host hasn't accepted: 24 hours after it was made, or when booking closes, whichever is first.
create or replace function public.booking_reply_by(p_order_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select least(
    o.created_at + interval '24 hours',
    coalesce(public.booking_closes_at(min(l.order_deadline)), o.created_at + interval '24 hours')
  )
  from public.orders o
  left join public.order_items oi on oi.order_id = o.id
  left join public.listings l on l.id = oi.listing_id
  where o.id = p_order_id
  group by o.id, o.created_at
$$;

grant execute on function public.booking_reply_by(uuid) to authenticated;

-- 3) Checkout refuses a booking once booking has closed (same function as before, plus that one check) ------------------------

create or replace function public._price_cart(p_user uuid, p_items jsonb, p_promo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := nullif(upper(trim(coalesce(p_promo, ''))), '');
  v_promo public.promo_codes%rowtype;
  v_percent int := 0;
  v_bad int;
  r record;
  v_gross numeric;
  v_disc numeric;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_per_cook jsonb := '[]'::jsonb;
  v_items jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_cart');
  end if;

  if exists (select 1 from public._cart_lines(p_items) where qty is null or qty < 1 or qty > 50) then
    return jsonb_build_object('ok', false, 'error', 'bad_quantity');
  end if;

  select count(*) into v_bad
  from public._cart_lines(p_items) q left join public.listings l on l.id = q.listing_id
  where l.id is null;
  if v_bad > 0 then
    return jsonb_build_object('ok', false, 'error', 'item_not_found');
  end if;

  select count(*) into v_bad
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
  where coalesce(l.available, true) = false
     or (l.portions_available is not null and l.portions_available < q.qty);
  if v_bad > 0 then
    return jsonb_build_object('ok', false, 'error', 'sold_out');
  end if;

  -- Booking closes at 11:59 PM the night before the dinner (hosts shop and prep the night before)
  select count(*) into v_bad
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
  where l.order_deadline is not null and now() >= public.booking_closes_at(l.order_deadline);
  if v_bad > 0 then
    return jsonb_build_object('ok', false, 'error', 'booking_closed');
  end if;

  if v_code is not null then
    select * into v_promo from public.promo_codes where code = v_code and active = true;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'promo_not_found');
    end if;
    if v_promo.expires_at is not null and v_promo.expires_at < now() then
      return jsonb_build_object('ok', false, 'error', 'promo_expired');
    end if;
    if v_promo.max_redemptions is not null and v_promo.redemption_count >= v_promo.max_redemptions then
      return jsonb_build_object('ok', false, 'error', 'promo_exhausted');
    end if;
    if exists (select 1 from public.promo_redemptions where code = v_code and user_id = p_user) then
      return jsonb_build_object('ok', false, 'error', 'promo_already_used');
    end if;
    v_percent := v_promo.discount_percent;
  end if;

  -- One order per host, so the discount is rounded per host.
  for r in
    select l.cook_id, sum(l.price * q.qty) as gross
    from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
    group by l.cook_id
    order by l.cook_id
  loop
    v_gross := r.gross;
    v_disc := round(v_gross * v_percent / 100.0, 2);
    v_subtotal := v_subtotal + v_gross;
    v_discount := v_discount + v_disc;
    v_total := v_total + (v_gross - v_disc);
    v_per_cook := v_per_cook || jsonb_build_object('cook_id', r.cook_id, 'gross', v_gross, 'discount', v_disc, 'total', v_gross - v_disc);
  end loop;

  select jsonb_agg(jsonb_build_object('listing_id', l.id, 'quantity', q.qty, 'price', l.price, 'cook_id', l.cook_id))
  into v_items
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id;

  return jsonb_build_object(
    'ok', true,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'total', v_total,
    'percent', v_percent,
    'promo_code', v_code,
    'per_cook', v_per_cook,
    'items', v_items
  );
end;
$$;

revoke all on function public._price_cart(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public._price_cart(uuid, jsonb, text) to service_role;

-- 4) Whenever a booking is cancelled: why, whether it is refunded, and the seats go back ------------------------------------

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

-- 5) Expire bookings the host didn't answer in time ---------------------------------------------------------------------------
-- Run by the schedule (every 15 minutes, everyone's) and by the app when a guest or host opens their bookings (only theirs).

create or replace function public.expire_unanswered_bookings()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  -- Mark this as the system's update (for this call only), so the cancel trigger keeps the 'host_no_reply' reason
  perform set_config('yendidii.system_update', 'on', true);
  with due as (
    select o.id
    from public.orders o
    where o.status = 'New'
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

notify pgrst, 'reload schema';

-- 6) Before you turn on refunds: see what the first run would do ------------------------------------------------------------
-- Paid bookings already stuck on "Awaiting host" past their reply-by time will be expired and queued for a refund the first
-- time the schedule runs. To list them first, run this on its own:
--
--   select o.id, o.created_at, o.total, o.payment_method, o.payment_status, o.payment_reference, public.booking_reply_by(o.id) as reply_by
--   from public.orders o
--   where o.status = 'New' and public.booking_reply_by(o.id) <= now()
--   order by o.created_at;

-- 7) The schedule: every 15 minutes -----------------------------------------------------------------------------------------

create extension if not exists pg_cron with schema extensions;

select cron.unschedule('expire-unanswered-bookings')
where exists (select 1 from cron.job where jobname = 'expire-unanswered-bookings');

select cron.schedule('expire-unanswered-bookings', '*/15 * * * *', 'select public.expire_unanswered_bookings()');
