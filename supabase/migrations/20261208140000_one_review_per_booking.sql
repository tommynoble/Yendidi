-- ONE REVIEW PER EVENT: a guest rates an event once, even if they booked it more than once. The app already checks
-- before posting; this makes the database refuse a second review too (a double tap, two phones, an old app version).
-- If this fails with "could not create unique index", someone already has two reviews for the same event or booking:
-- tell the developer before deleting anything.

create unique index if not exists reviews_one_per_order
  on public.reviews (order_id)
  where order_id is not null;

create unique index if not exists reviews_one_per_guest_event
  on public.reviews (user_id, listing_id)
  where listing_id is not null;

notify pgrst, 'reload schema';
