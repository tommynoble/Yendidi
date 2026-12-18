-- A BOOKING IS IN ITS DINNER'S CURRENCY
-- orders.currency (20261214120000_add_currency.sql) defaults to 'GHS', and checkout (place_order) never sets it, so a
-- booking of a pounds dinner was saved as cedis. Now, the moment a booking's dinner is attached (an order_items row),
-- the booking takes that dinner's currency. A cart only ever holds one currency (the app blocks mixing), so every
-- item of a booking agrees.
-- Also corrects the bookings already made. Safe to run more than once.

create or replace function public.order_currency_from_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders o
     set currency = l.currency
    from public.listings l
   where l.id = new.listing_id
     and o.id = new.order_id
     and o.currency is distinct from l.currency;
  return new;
end;
$$;

drop trigger if exists tr_order_currency_from_listing on public.order_items;
create trigger tr_order_currency_from_listing
  after insert on public.order_items
  for each row execute function public.order_currency_from_listing();

-- Bookings made before this: copy the currency over from their dinner
update public.orders o
   set currency = l.currency
  from public.order_items oi
  join public.listings l on l.id = oi.listing_id
 where oi.order_id = o.id
   and o.currency is distinct from l.currency;
