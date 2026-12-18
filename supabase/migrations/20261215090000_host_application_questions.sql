-- The new card-by-card host application asks three more questions, so reviewers can judge a host before approving them.
-- Stored as short codes (the app shows the friendly wording):
--   cooking_experience: under_1 | 1_5 | 5_10 | 10_plus
--   hosting_experience: not_yet | friends_family | paid_events
--   hosting_space:      own_home | shared_home | other_space | not_yet
-- max_session_capacity now holds the size of the host's FIRST gathering (4, 8, 12 or 20 guests, 20 at most).
-- All three are optional at the database level so older applications stay valid.
alter table public.cook_applications
    add column if not exists cooking_experience text,
    add column if not exists hosting_experience text,
    add column if not exists hosting_space text,
    -- how the hosting address was given: gps (standing there) or typed (entered by hand and confirmed on a map)
    add column if not exists location_method text;
