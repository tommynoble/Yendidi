-- 20% on every booking, old ones included (the 10% bookings were all test bookings).
-- The lock trigger normally stops a booking's rate changing, so it is paused for this one update.
alter table public.orders disable trigger orders_lock_platform_fee;
update public.orders set platform_fee_percent = 20 where platform_fee_percent <> 20;
alter table public.orders enable trigger orders_lock_platform_fee;
alter table public.orders alter column platform_fee_percent set default 20;
