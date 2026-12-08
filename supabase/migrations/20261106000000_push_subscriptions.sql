-- On Time: which browsers get the daily reminder and when, one row per browser.
-- A browser's endpoint is its address at its push service (Apple, Google, …);
-- p256dh and auth are its keys for encrypting what's sent to it.
create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  -- "HH:MM" in the browser's own time zone.
  remind_at text not null check (remind_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  time_zone text not null,
  -- The last day this browser's reminder was dealt with, so it comes only once.
  last_sent_on date,
  updated_at timestamptz not null default now()
);

create index push_subscriptions_user_id on public.push_subscriptions (user_id);

-- Row-level security: every query only sees the rows these rules allow.
alter table public.push_subscriptions enable row level security;

create policy "Read your own reminders"
  on public.push_subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Create your own reminders"
  on public.push_subscriptions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Change your own reminders"
  on public.push_subscriptions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Remove your own reminders"
  on public.push_subscriptions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.push_subscriptions to authenticated;
revoke all on public.push_subscriptions from anon;

-- The server's secret key acts as service_role. It sends the reminders, so it
-- reads every browser's row and the calendar of whoever is due.
grant select, update, delete on public.push_subscriptions to service_role;
grant select on public.calendars to service_role;
