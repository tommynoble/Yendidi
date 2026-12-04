-- WHO IS COMING: the guests with a confirmed booking on a listing, for the avatar stack and "Who's at the Table" on its posting.
-- Orders are private to the guest and the host, so other people can't read them directly. This function returns only what a
-- posting should show: a first name, the profile photo and the number of seats. Never a last name, phone, email or order detail.
-- A guest appears once the host has accepted their (paid) booking, and stays through cooking, ready and completed.

create or replace function public.listing_guests(p_listing_id uuid)
returns table (first_name text, avatar_url text, seats int)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Guest') as first_name,
         p.avatar_url,
         sum(oi.quantity)::int as seats
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.profiles p on p.id = o.user_id
  where oi.listing_id = p_listing_id
    and o.status in ('Accepted', 'Cooking', 'Ready', 'Completed')
    and o.payment_status = 'success'
  group by o.user_id, p.full_name, p.avatar_url
  order by min(o.created_at)
  limit 12
$$;

revoke all on function public.listing_guests(uuid) from public;
grant execute on function public.listing_guests(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
