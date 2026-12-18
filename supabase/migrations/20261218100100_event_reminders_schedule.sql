-- Starts the event reminder job (see 20261218100000_event_reminders.sql). Run only after the event_reminders webhook exists.
-- Turns on the scheduler (pg_cron) first: it was never on in this project, so the cron.schedule lines in earlier files failed.
create extension if not exists pg_cron with schema extensions;
select cron.schedule('queue-event-reminders', '*/15 * * * *', 'select public.queue_event_reminders()');
