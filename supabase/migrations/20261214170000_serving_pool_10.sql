-- THE SERVING POOL GOES FROM 6 TO 10 SEATS (lib/schedule.ts SESSION_SERVING_CAP)
-- The app works out "seats booked" as pool minus listings.portions_available. Events posted with the old pool of 6 get the
-- 4 extra seats here, so their booked counts stay right (e.g. 5 left of 6 = 1 booked becomes 9 left of 10 = still 1 booked)
-- and upcoming ones can take 4 more guests. Cancelled events are left alone. Only rows from the 6-seat era (0-6 left) change.
-- Run once.

update public.listings
set portions_available = portions_available + 4
where portions_available between 0 and 6
  and cancelled_at is null;
