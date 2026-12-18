-- REJECTION REASON
-- When an admin says "not yet" to a host application, they give a short reason. The app shows it kindly on the person's
-- Profile ("What to update: ..."), and they can update their answers and send the application again.
-- Approving clears any old reason. Replaces admin_review_application from 20261215120000 with a version that takes the reason.

alter table public.profiles
  add column if not exists cook_rejection_reason text;

drop function if exists public.admin_review_application(uuid, text);

create or replace function public.admin_review_application(p_user_id uuid, p_decision text, p_reason text default null)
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
        cook_approved_at = now(),
        cook_rejection_reason = null
    where id = p_user_id;
  else
    update public.profiles
    set cook_application_status = 'rejected',
        cook_rejection_reason = nullif(trim(coalesce(p_reason, '')), '')
    where id = p_user_id;
  end if;

  if not found then
    raise exception 'No profile found for this person';
  end if;
end;
$$;

revoke all on function public.admin_review_application(uuid, text, text) from public, anon;
grant execute on function public.admin_review_application(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
