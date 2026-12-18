-- ADMIN: REVIEW A HOST APPLICATION
-- The admin website approves or rejects a host with one call. It updates both places at once, so they never disagree:
--   * the application (cook_applications.status)
--   * the person's profile (cook_application_status, role, cook_approved_at), which is what the app checks
-- Only an admin can run it. Needs public.is_admin() from 20261215110000_lock_host_status.sql.

-- Admins can read every application (the admin page lists them all)
drop policy if exists "Admins can read applications" on public.cook_applications;
create policy "Admins can read applications" on public.cook_applications
  for select using (public.is_admin());

create or replace function public.admin_review_application(p_user_id uuid, p_decision text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can review host applications';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected';
  end if;

  update public.cook_applications set status = p_decision
  where user_id = p_user_id and status = 'pending';

  if p_decision = 'approved' then
    update public.profiles
    set cook_application_status = 'approved',
        role = case when role = 'ADMIN' then role else 'COOK' end,
        cook_approved_at = now()
    where id = p_user_id;
  else
    update public.profiles
    set cook_application_status = 'rejected'
    where id = p_user_id;
  end if;

  if not found then
    raise exception 'No profile found for this person';
  end if;
end;
$$;

revoke all on function public.admin_review_application(uuid, text) from public, anon;
grant execute on function public.admin_review_application(uuid, text) to authenticated;

notify pgrst, 'reload schema';
