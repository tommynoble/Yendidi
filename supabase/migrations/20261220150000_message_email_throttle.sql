-- Message emails go out at most once per chat per hour to each side. These remember when each side was last emailed
-- (see supabase/functions/_shared/throttle.ts and the messages handler in send-push).
alter table public.conversations
  add column if not exists guest_emailed_at timestamptz,
  add column if not exists cook_emailed_at timestamptz;

notify pgrst, 'reload schema';
