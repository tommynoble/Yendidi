-- When check-in opens: 3 hours before the event starts (when the guest's booking says "Doors open") until the booking
-- finishes, 4 hours after the start. A pass scanned earlier is not refused: the host sees "Too early to check in" and can
-- check the guest in anyway, which is recorded in checked_in_early. Apps that don't send p_allow_early still work.

alter table public.orders add column if not exists checked_in_early boolean not null default false;

drop function if exists public.check_in_guest(uuid, text);

create function public.check_in_guest(p_order_id uuid, p_method text default null, p_allow_early boolean default false)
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
  v_event_at timestamptz;
  v_early boolean := false;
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
  select coalesce(sum(coalesce(oi.quantity, 1)), 1)::int, min(l.title), min(l.order_deadline)
    into v_seats, v_title, v_event_at
    from public.order_items oi left join public.listings l on l.id = oi.listing_id
   where oi.order_id = p_order_id;

  -- Only one scan can stamp it: a second scan (or a second phone at the same moment) finds it already set.
  -- Only this function may set checked_in_at (see guard_checked_in_at below). A guest who arrives late after being marked
  -- as a no-show is here after all, so the no-show mark goes.
  -- The check-in window (only for a pass not used yet; a used pass always answers "Already checked in"):
  -- it opens 3 hours before the start, when the guest's booking says "Doors open", and closes when the booking finishes,
  -- 4 hours after the start. Earlier than that the host is asked first and can still check the guest in (p_allow_early);
  -- that is recorded in checked_in_early.
  if v_event_at is not null and v_order.checked_in_at is null then
    if now() > v_event_at + interval '4 hours' then
      return jsonb_build_object('status', 'event_over');
    end if;
    if now() < v_event_at - interval '3 hours' then
      if not coalesce(p_allow_early, false) then
        return jsonb_build_object('status', 'too_early', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'event_at', v_event_at);
      end if;
      v_early := true;
    end if;
  end if;

  perform set_config('yendidii.checkin', 'on', true);
  update public.orders set checked_in_at = now(), no_show = false, checked_in_early = v_early,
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

revoke all on function public.check_in_guest(uuid, text, boolean) from public, anon;
grant execute on function public.check_in_guest(uuid, text, boolean) to authenticated;

create or replace function public.guard_checked_in_at()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('yendidii.checkin', true), '') <> 'on' then
    new.checked_in_at := old.checked_in_at;
    new.checkin_method := old.checkin_method;
    new.checked_in_early := old.checked_in_early;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
