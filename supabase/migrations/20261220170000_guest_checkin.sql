-- Guest check-in at the door. The guest pass shows a QR code (yendidii://checkin/<booking id>); the host scans it and the app
-- calls check_in_guest(). Only the event's own host can check a booking in, only once it's accepted, and only once.

alter table public.orders add column if not exists checked_in_at timestamptz;

create or replace function public.check_in_guest(p_order_id uuid)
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
  update public.orders set checked_in_at = now()
   where id = p_order_id and checked_in_at is null
  returning checked_in_at into v_stamped;

  if v_stamped is null then
    select checked_in_at into v_stamped from public.orders where id = p_order_id;
    return jsonb_build_object('status', 'already_checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
  end if;
  return jsonb_build_object('status', 'checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
end;
$$;

revoke all on function public.check_in_guest(uuid) from public, anon;
grant execute on function public.check_in_guest(uuid) to authenticated;

notify pgrst, 'reload schema';
