-- Check-in hardening (after review):
-- * check_in_guest also clears no_show, so a late guest who was marked as a no-show and then scanned in isn't treated as one.
-- * checked_in_at can only be changed by check_in_guest. Guests can update their own orders row (for example to cancel),
--   so without this a guest could clear checked_in_at and hand the same pass to someone else.

-- no_show was meant to come from 20261209120000_auto_complete_bookings.sql, which never ran on production; the app's
-- No-show button and this function both use it.
alter table public.orders add column if not exists no_show boolean not null default false;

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
  -- Only this function may set checked_in_at (see guard_checked_in_at below). A guest who arrives late after being marked
  -- as a no-show is here after all, so the no-show mark goes.
  perform set_config('yendidii.checkin', 'on', true);
  update public.orders set checked_in_at = now(), no_show = false
   where id = p_order_id and checked_in_at is null
  returning checked_in_at into v_stamped;

  if v_stamped is null then
    select checked_in_at into v_stamped from public.orders where id = p_order_id;
    return jsonb_build_object('status', 'already_checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
  end if;
  return jsonb_build_object('status', 'checked_in', 'guest', coalesce(v_guest, 'Guest'), 'seats', v_seats, 'title', v_title, 'checked_in_at', v_stamped);
end;
$$;

create or replace function public.guard_checked_in_at()
returns trigger
language plpgsql
as $$
begin
  if new.checked_in_at is distinct from old.checked_in_at
     and coalesce(current_setting('yendidii.checkin', true), '') <> 'on' then
    new.checked_in_at := old.checked_in_at;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_checked_in_at on public.orders;
create trigger orders_guard_checked_in_at
  before update on public.orders
  for each row execute function public.guard_checked_in_at();

notify pgrst, 'reload schema';
