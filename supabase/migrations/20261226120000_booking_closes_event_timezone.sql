-- Bookings close at midnight the night before the event on the EVENT'S own clock, not Ghana's.
-- Before this, booking_closes_at() always used Africa/Accra, so a New York event closed at 7 PM New York time the night
-- before while the app still showed "Reserve seats" until midnight, and late tries failed with "booking closed".
-- event_timezone() (host's saved zone, else the event's currency, else the host's country) is the same clock the
-- host-reply deadline (booking_reply_by) already uses. Ghana events are unchanged (Accra is still their clock).

create or replace function public.booking_closes_at(p_event timestamptz, p_listing uuid)
returns timestamptz
language sql
stable
security definer
set search_path to 'public'
as $$
  select (date_trunc('day', p_event at time zone public.event_timezone(p_listing))) at time zone public.event_timezone(p_listing)
$$;

-- Same function as before, with only the closing check switched to the event's own clock.
CREATE OR REPLACE FUNCTION public._price_cart(p_user uuid, p_items jsonb, p_promo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- A cancelled event takes no bookings at all
  select count(*) into v_bad
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
  where l.cancelled_at is not null;
  if v_bad > 0 then
    return jsonb_build_object('ok', false, 'error', 'event_cancelled');
  end if;

  -- The host paused new bookings (guests already booked keep their seats)
  select count(*) into v_bad
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
  where coalesce(l.is_active, true) = false;
  if v_bad > 0 then
    return jsonb_build_object('ok', false, 'error', 'not_taking_bookings');
  end if;

  -- Booking closes at 11:59 PM the night before the dinner, on the event's own clock (hosts shop and prep the night before)
  select count(*) into v_bad
  from public._cart_lines(p_items) q join public.listings l on l.id = q.listing_id
  where l.order_deadline is not null and now() >= public.booking_closes_at(l.order_deadline, l.id);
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
$function$;
