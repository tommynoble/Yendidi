-- CALL THE REFUND SENDER WHEN A BOOKING IS OWED A REFUND
-- Pushes on this project don't use a dashboard webhook: a database helper, public.notify_send_push() (made in the dashboard,
-- it holds the URL and the x-webhook-secret), calls the send-push edge function. This copies that helper inside the database
-- as public.notify_process_refunds(), pointed at the process-refunds edge function, so the secret is never shown or retyped.
-- It fires only when a booking is marked as owed a refund (refund_status = 'pending').
-- Run in the Supabase SQL Editor after 20261220210000_auto_refunds.sql. Safe to run more than once.

do $$
declare
  src text;
begin
  select pg_get_functiondef('public.notify_send_push()'::regprocedure) into src;
  if position('send-push' in src) = 0 then
    raise exception 'notify_send_push() does not mention send-push; set up the refund webhook another way';
  end if;
  src := replace(src, 'notify_send_push', 'notify_process_refunds');
  src := replace(src, 'send-push', 'process-refunds');
  execute src;
end $$;

drop trigger if exists orders_process_refunds on public.orders;
create trigger orders_process_refunds
  after update on public.orders
  for each row
  when (new.refund_status = 'pending')
  execute function public.notify_process_refunds();

-- Check: both should be true
select
  (select prosrc ilike '%process-refunds%' and prosrc not ilike '%send-push%' from pg_proc where proname = 'notify_process_refunds') as helper_points_at_refunds,
  (select count(*) = 1 from pg_trigger where tgname = 'orders_process_refunds') as rule_installed;
