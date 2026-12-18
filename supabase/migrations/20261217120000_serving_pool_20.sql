-- THE SERVING POOL GOES FROM 10 TO 20 SEATS (lib/schedule.ts SESSION_SERVING_CAP), the same as the largest first gathering a
-- host can pick on their application. The app works out "seats booked" as pool minus listings.portions_available, so events
-- posted with the pool of 10 get the 10 extra seats here: their booked counts stay right (7 left of 10 = 3 booked becomes
-- 17 left of 20 = still 3 booked) and upcoming ones can take 10 more guests. Cancelled events are left alone, as in
-- 20261214170000_serving_pool_10.sql. Only rows from the 10-seat era (0-10 left) change. Run once, with the app update.
update public.listings set portions_available = portions_available + 10 where portions_available between 0 and 10 and cancelled_at is null;
