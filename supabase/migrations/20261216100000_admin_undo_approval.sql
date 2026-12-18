-- UNDO APPROVAL
-- For a host approved by mistake: puts them back to "pending" so the team can review them again (Approve or Not yet).
-- Their role goes back to EATER straight away, so they can't post events. Their answers and locked location are kept.
-- Events they already posted are not touched. Only admins can call it (admin site "Undo approval" button).
create or replace function public.admin_undo_approval(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can undo an approval';
  end if;
  update public.profiles
  set cook_application_status = 'pending',
      role = case when role = 'ADMIN' then role else 'EATER' end,
      cook_approved_at = null
  where id = p_user_id and cook_application_status = 'approved';
  if not found then
    raise exception 'This person is not approved';
  end if;
  update public.cook_applications set status = 'pending'
  where user_id = p_user_id and status = 'approved';
end;
$$;

revoke all on function public.admin_undo_approval(uuid) from public, anon;
grant execute on function public.admin_undo_approval(uuid) to authenticated;

notify pgrst, 'reload schema';
