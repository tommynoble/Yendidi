-- HOST TRACK RECORD: "guests hosted" and "bookings done" on a kitchen's public page.
-- Orders are private to the guest and the host, so visitors can't count them directly (and profiles.served_count only
-- refreshes when a review is written, so it goes stale). This function returns just two totals for a host, never any
-- order, guest or payment detail:
--   bookings_done  = bookings the host has completed
--   guests_hosted  = seats in those bookings (one seat is one guest at the table)
-- Same rule as listing_guests: only paid (or free-during-launch) bookings that actually happened count.

create or replace function public.host_public_stats(p_cook_id uuid)
returns table (bookings_done int, guests_hosted int)
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct o.id)::int as bookings_done,
         coalesce(sum(oi.quantity), 0)::int as guests_hosted
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.cook_id = p_cook_id
    and o.status = 'Completed'
    and o.payment_status = 'success'
$$;

revoke all on function public.host_public_stats(uuid) from public;
grant execute on function public.host_public_stats(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
