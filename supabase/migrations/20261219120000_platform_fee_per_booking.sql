-- The platform fee is locked into each booking when it's made, so changing the rate never shrinks money a host already earned.
-- Bookings made before this change keep 10%; every new booking takes the current rate (20%).

-- 1. The rate, in one place. Change it here (and in lib/earnings.ts) to change the fee for future bookings.
create or replace function public.current_platform_fee_percent()
returns int language sql immutable as $$ select 20 $$;

-- 2. Each booking remembers its rate. Existing bookings are set to 10%.
alter table public.orders add column if not exists platform_fee_percent int;
update public.orders set platform_fee_percent = 10 where platform_fee_percent is null;
alter table public.orders alter column platform_fee_percent set not null;

-- New bookings always take the current rate, and nobody can change it afterwards (not even the app).
create or replace function public.lock_order_platform_fee()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.platform_fee_percent := public.current_platform_fee_percent();
  else
    new.platform_fee_percent := old.platform_fee_percent;
  end if;
  return new;
end $$;

drop trigger if exists orders_lock_platform_fee on public.orders;
create trigger orders_lock_platform_fee
  before insert or update on public.orders
  for each row execute function public.lock_order_platform_fee();

-- 3. Payout requests are worked out on the server, so the amount can't be faked by a changed app.
--    Hosts are paid on the full seat price (total + promo discount, which YenDidii covers), less each booking's own fee.
create or replace function public.request_payout()
returns public.payouts
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  gross numeric;
  net numeric;
  p public.payouts;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce((select payoneer_email from profiles where id = uid), '') = '' then
    raise exception 'Add your Payoneer email first';
  end if;

  -- Lock this host's unpaid bookings so two taps can't request the same money twice
  perform 1 from orders
    where cook_id = uid and status = 'Completed' and payout_id is null
      and coalesce(payment_method, '') <> 'free'
    for update;

  select coalesce(sum(coalesce(total, 0) + coalesce(discount_amount, 0)), 0),
         coalesce(sum((coalesce(total, 0) + coalesce(discount_amount, 0)) * (1 - platform_fee_percent / 100.0)), 0)
    into gross, net
    from orders
    where cook_id = uid and status = 'Completed' and payout_id is null
      and coalesce(payment_method, '') <> 'free';

  net := round(net, 2);
  if net < 30 then raise exception 'You need at least 30 available to request a payout'; end if;

  insert into payouts (cook_id, amount, platform_fee_percent, status)
    values (uid, net, round(100 * (1 - net / gross))::int, 'pending')
    returning * into p;

  update orders set payout_id = p.id
    where cook_id = uid and status = 'Completed' and payout_id is null
      and coalesce(payment_method, '') <> 'free';

  return p;
end $$;

revoke all on function public.request_payout() from public, anon;
grant execute on function public.request_payout() to authenticated;

-- Hosts no longer write payout rows themselves; they go through request_payout().
drop policy if exists "Cooks can request their own payouts" on public.payouts;

notify pgrst, 'reload schema';
