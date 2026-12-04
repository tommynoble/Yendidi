-- REPORTING for event listings and reviews (App Store guideline 1.2: users must be able to flag objectionable content).
-- Run once in the Supabase SQL editor. You review reports in the Supabase table editor (public.content_reports).

create table if not exists public.content_reports (
  id uuid default gen_random_uuid() primary key,
  reporter_id uuid references public.profiles(id) on delete cascade not null,
  target_type text not null check (target_type in ('listing', 'review')),
  target_id uuid not null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (reason in ('spam_or_scam', 'inappropriate', 'misleading', 'unsafe', 'harassment', 'other')),
  details text check (char_length(details) <= 1000),
  status text default 'open' not null check (status in ('open', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.content_reports enable row level security;

drop policy if exists "Users can file content reports as themselves" on public.content_reports;
create policy "Users can file content reports as themselves"
  on public.content_reports for insert with check (auth.uid() = reporter_id);

drop policy if exists "Users can view their own content reports" on public.content_reports;
create policy "Users can view their own content reports"
  on public.content_reports for select using (auth.uid() = reporter_id);

create index if not exists content_reports_open_idx on public.content_reports (status, created_at desc);

notify pgrst, 'reload schema';
