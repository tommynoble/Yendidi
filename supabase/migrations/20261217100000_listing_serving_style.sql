-- SERVING STYLE
-- How the food is served at an event, picked by the host when posting (optional): plated, family style, buffet or
-- small plates. Shown to guests in the event's Gathering Notes. Empty = not said.
-- (Extras like a DJ or live band need no column: they live in atmosphere_tags with the games and music.)
alter table public.listings add column if not exists serving_style text;
alter table public.listings drop constraint if exists listings_serving_style_check;
alter table public.listings add constraint listings_serving_style_check check (serving_style is null or serving_style in ('plated', 'family', 'buffet', 'small_plates'));
notify pgrst, 'reload schema';
