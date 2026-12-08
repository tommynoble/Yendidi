-- GUEST PROFILE NUMBERS: "tables joined" and "reviews" on a guest's public profile page.
-- Orders are private to the guest and the host, so other people can't count them directly. This function returns just two
-- totals for a guest, never any order, host, place or payment detail:
--   tables_joined   = bookings the guest has completed (same rule as listing_guests: paid, or free during launch)
--   reviews_written = reviews the guest has left for hosts

create or replace function public.guest_public_stats(p_user_id uuid)
returns table (tables_joined int, reviews_written int)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*)::int from public.orders o
      where o.user_id = p_user_id
        and o.status = 'Completed'
        and o.payment_status = 'success') as tables_joined,
    (select count(*)::int from public.reviews r
      where r.user_id = p_user_id) as reviews_written
$$;

revoke all on function public.guest_public_stats(uuid) from public;
grant execute on function public.guest_public_stats(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
