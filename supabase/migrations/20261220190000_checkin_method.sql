-- How each guest was checked in, so a dispute ("I was there!") or a run of failed scans can be looked into later:
--   qr_photo    host took a photo of the pass QR inside the app
--   qr_live     host scanned the pass with the in-app live scanner (app version 1.0.3 on)
--   deep_link   host scanned the pass with the iPhone Camera, which opened the app
--   manual_code host typed the 6-character code from the guest's pass ("Can't scan?")
--   unknown     an older app that doesn't say
-- Like checked_in_at, only check_in_guest() may set it.

alter table public.orders add column if not exists checkin_method text
  check (checkin_method in ('qr_photo', 'qr_live', 'deep_link', 'manual_code', 'unknown'));

-- A new optional argument changes the function's signature, so the old one is dropped first (otherwise both would exist
-- and calls with only p_order_id would be ambiguous). Apps that don't send p_method still work.
drop function if exists public.check_in_guest(uuid);

create function public.check_in_guest(p_order_id uuid, p_method text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_guest text;
  v_seats int;
  v_title text;
  v_stamped timestamptz;
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_order.cook_id is distinct from auth.uid() then
    return jsonb_build_object('status', 'not_your_event');
  end if;
  if v_order.status = 'Cancelled' then
    return jsonb_build_object('status', 'cancelled');
  end if;
  if v_order.status = 'New' then
    return jsonb_build_object('status', 'not_confirmed');
  end if;
  if v_order.status = 'Completed' then
    return jsonb_build_object('status', 'event_over');
  end if;

  -- "Ama Owusu" -> "Ama O."
  select case when array_length(regexp_split_to_array(trim(coalesce(full_name, '')), '\s+'), 1) > 1
              then split_part(trim(full_name), ' ', 1) || ' ' || upper(left((regexp_split_to_array(trim(full_name), '\s+'))[array_length(regexp_split_to_array(trim(full_name), '\s+'), 1)], 1)) || '.'
              else coalesce(nullif(trim(full_name), ''), 'Guest') end
    into v_guest
    from public.profiles where id = v_order.user_id;
  select coalesce(sum(coalesce(oi.quantity, 1)), 1)::int, min(l.title)
    into v_seats, v_title
    from public.order_items oi left join public.listings l on l.id = oi.listing_id
   where oi.order_id = p_order_id;

  -- Only one scan can stamp it: a second scan (or a second phone at the same moment) finds it already set.
  -- Only this function may set checked_in_at (see guard_checked_in_at below). A guest who arrives late after being marked
  -- as a no-show is here after all, so the no-show mark goes.
  perform set_config('yendidii.checkin', 'on', true);
  update public.orders set checked_in_at = now(), no_show = false,
         checkin_method = case when p_method in ('qr_photo', 'qr_live', 'deep_link', 'manual_code') then p_method else 'unknown' end
   where id = p_order_id and checked_in_at is null
  returning checked_in_at into v_stamped;

  if v_stamped is null then
    select checked_in_at into v_stamped from public.orders where id = p_order_id;
    return jsonb_build_object('status', 'already_checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
  end if;
  return jsonb_build_object('status', 'checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
end;
$$;

revoke all on function public.check_in_guest(uuid, text) from public, anon;
grant execute on function public.check_in_guest(uuid, text) to authenticated;

create or replace function public.guard_checked_in_at()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('yendidii.checkin', true), '') <> 'on' then
    new.checked_in_at := old.checked_in_at;
    new.checkin_method := old.checkin_method;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
