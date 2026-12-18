-- REMOVE APPLICATION
-- Deletes a person's host application(s) completely. They go back to being a guest with no application, so the app shows
-- "Become a host" again and they can apply from scratch. Their account, bookings and any events they posted are kept.
-- Only admins can call it (admin site "Remove" button).
create or replace function public.admin_remove_application(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can remove host applications';
  end if;
  delete from public.cook_applications where user_id = p_user_id;
  update public.profiles
  set cook_application_status = null,
      role = case when role = 'ADMIN' then role else 'EATER' end,
      cook_approved_at = null,
      cook_rejection_reason = null
  where id = p_user_id;
  if not found then
    raise exception 'No profile found for this person';
  end if;
end;
$$;

revoke all on function public.admin_remove_application(uuid) from public, anon;
grant execute on function public.admin_remove_application(uuid) to authenticated;

notify pgrst, 'reload schema';
