-- ADMIN: USERS & METRICS
-- One admin-only call for the admin site's "Users & metrics" tab: everyone who signed up, newest first, with what the
-- sign-in table knows (email, how they signed up, joined, last sign-in) and what the app knows (profile, device from
-- their notification token, bookings, amount spent per currency, events posted). Refuses anyone who isn't an admin.
-- Device is only known for people who allowed notifications (that's where iPhone/Android is saved).
create or replace function public.admin_list_users() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can see users'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.joined_at desc) from (
    select u.id, u.email, u.phone, u.created_at as joined_at, u.last_sign_in_at, u.email_confirmed_at,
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
revoke all on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;
notify pgrst, 'reload schema';
