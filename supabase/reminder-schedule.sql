-- Has the database call /api/send-reminders every minute, so reminders go out
-- even with every copy of the app closed. Vercel's free plan runs its own
-- scheduled jobs only once a day, which couldn't honor a time Mark picks.
--
-- Run it once in the Supabase dashboard's SQL Editor, after replacing
-- __CRON_SECRET__ with CRON_SECRET from .env. It stays out of migrations/ because
-- it only makes sense on the real project, and the filled-in copy holds a secret.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('__CRON_SECRET__', 'reminders_cron_secret');

select cron.schedule(
  'send-daily-reminders',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://on-time-sepia.vercel.app/api/send-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'reminders_cron_secret'
        )
      ),
      timeout_milliseconds := 30000
    );
  $job$
);

-- A log row per minute adds up on the free plan, so only the last 3 days stay.
select cron.schedule(
  'clean-reminder-history',
  '0 10 * * *',
  $job$
    delete from cron.job_run_details where end_time < now() - interval '3 days';
  $job$
);
