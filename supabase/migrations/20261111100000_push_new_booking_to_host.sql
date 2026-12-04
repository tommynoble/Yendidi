-- Push notification to the HOST the moment a guest's booking comes in (the guest side already gets one whenever the status changes).
-- Run once in the Supabase SQL editor, then redeploy the send-push Edge Function from the dashboard so it handles the new case.
-- Uses the same helper as the other push triggers (public.notify_send_push()).

drop trigger if exists orders_push_insert on public.orders;

create trigger orders_push_insert
after insert on public.orders
for each row
execute function public.notify_send_push();
