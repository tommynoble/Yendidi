-- NEEDS FURTHER ATTENTION
-- An admin can mark a pending host application as needing a closer look (for example a typed address to double-check)
-- without approving or rejecting it. The applicant's "We're reviewing it" step in the app then reads
-- "Needs further attention". Only admins can set or clear it. Needs public.is_admin() from 20261215110000.

alter table public.cook_applications
  add column if not exists needs_attention boolean not null default false,
  add column if not exists needs_attention_at timestamptz;

-- Applicants can still edit their own pending application, but never this flag or the status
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
    new.needs_attention := false;
    new.needs_attention_at := null;
  else
    new.status := old.status;
    new.needs_attention := old.needs_attention;
    new.needs_attention_at := old.needs_attention_at;
  end if;
  return new;
end;
$$;

create or replace function public.admin_set_needs_attention(p_user_id uuid, p_flag boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can flag host applications';
  end if;
  update public.cook_applications
  set needs_attention = p_flag,
      needs_attention_at = case when p_flag then now() else null end
  where user_id = p_user_id and status = 'pending';
  if not found then
    raise exception 'No pending application for this person';
  end if;
end;
$$;

revoke all on function public.admin_set_needs_attention(uuid, boolean) from public, anon;
grant execute on function public.admin_set_needs_attention(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
