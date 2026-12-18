-- The Host Academy: when a host finished all five lessons. Empty = not finished yet.
-- Later, publishing a host's first event will need this to be set.
alter table public.profiles
    add column if not exists host_academy_completed_at timestamptz;

notify pgrst, 'reload schema';
