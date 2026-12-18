-- ADMIN: BAN AND DELETE USERS (admin site, Users & metrics)
--  * admin_set_ban: a ban stops the person signing in and signs them out of every device (within the hour, when their
--    current access token runs out). Lifting it lets them sign in again. Their data is kept.
--  * admin_delete_user: deletes the account for good, the same way "Delete account" in the app does (every table is
--    on delete cascade, so their profile, bookings, events, applications and messages go with it).
-- Admins can't be banned or deleted here (stops an admin locking themselves out). Also adds banned_until to
-- admin_list_users so the site can show who is banned.
create or replace function public.admin_set_ban(p_user_id uuid, p_ban boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can ban people'; end if;
  if exists (select 1 from public.profiles where id = p_user_id and role = 'ADMIN') then raise exception 'Admins cannot be banned'; end if;
  update auth.users set banned_until = case when p_ban then now() + interval '100 years' else null end where id = p_user_id;
  if not found then raise exception 'No account found for this person'; end if;
  if p_ban then delete from auth.sessions where user_id = p_user_id; end if;
end;
$$;
revoke all on function public.admin_set_ban(uuid, boolean) from public, anon;
grant execute on function public.admin_set_ban(uuid, boolean) to authenticated;
create or replace function public.admin_delete_user(p_user_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can delete people'; end if;
  if exists (select 1 from public.profiles where id = p_user_id and role = 'ADMIN') then raise exception 'Admins cannot be deleted here'; end if;
  delete from auth.users where id = p_user_id;
  if not found then raise exception 'No account found for this person'; end if;
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;
create or replace function public.admin_list_users() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can see users'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.joined_at desc) from (
    select u.id, u.email, u.phone, u.created_at as joined_at, u.last_sign_in_at, u.email_confirmed_at, u.banned_until,
      coalesce(u.raw_app_meta_data->>'provider', 'email') as provider,
      p.full_name, p.avatar_url, p.country_code, p.role, p.cook_application_status, p.kitchen_name,
      p.host_academy_completed_at, p.id_verified, p.loyalty_points, p.taste_profile,
      (select array_agg(distinct pt.platform) from public.push_tokens pt where pt.user_id = u.id) as platforms,
      (select count(*) from public.orders o where o.user_id = u.id) as bookings,
      (select jsonb_object_agg(x.currency, x.amount) from (select coalesce(o.currency, '?') as currency, sum(o.total) as amount from public.orders o where o.user_id = u.id and o.payment_status = 'success' group by 1) x) as spent,
      (select count(*) from public.listings l where l.cook_id = u.id) as events_posted
    from auth.users u left join public.profiles p on p.id = u.id
  ) t), '[]'::jsonb);
end;
$$;
notify pgrst, 'reload schema';
