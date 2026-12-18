-- LOCK HOST STATUS AND ROLE
-- Until now anyone could edit their own profile freely, so with a bit of know-how a person could mark themselves an
-- approved host (or even an admin) without being reviewed. From now on only an admin, the server, or the SQL editor can:
--   * change someone's role (EATER / COOK / ADMIN)
--   * approve or reject a host (cook_application_status, cook_approved_at)
--   * change an application's status in cook_applications
-- People can still apply: moving their own status to 'pending' is allowed (except once they're approved).
-- Blocked changes are quietly ignored rather than failing, so the app's normal saves (for example login re-sending
-- role 'EATER') never break, and an approved host is never accidentally turned back into a guest.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'ADMIN');
$$;

create or replace function public.protect_host_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The server (service role) and the SQL editor are trusted; so are admins
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'EATER';
    if new.cook_application_status in ('approved', 'rejected') then
      new.cook_application_status := 'pending';
    end if;
    new.cook_approved_at := null;
    return new;
  end if;

  -- UPDATE: keep whatever the admin last decided
  new.role := old.role;
  new.cook_approved_at := old.cook_approved_at;
  if new.cook_application_status is distinct from old.cook_application_status then
    -- the only change a person may make themselves: applying (or re-applying after a rejection)
    if not (new.cook_application_status = 'pending' and coalesce(old.cook_application_status, '') <> 'approved') then
      new.cook_application_status := old.cook_application_status;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_host_status on public.profiles;
create trigger protect_host_status
  before insert or update on public.profiles
  for each row execute function public.protect_host_status();

-- Applications: a person's own application always starts as 'pending', and only an admin can change its status
create or replace function public.protect_application_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
  else
    new.status := old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_application_status on public.cook_applications;
create trigger protect_application_status
  before insert or update on public.cook_applications
  for each row execute function public.protect_application_status();
