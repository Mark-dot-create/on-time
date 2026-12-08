-- On Time: leave reminders. A browser can now get a notification shortly before
-- it's time to leave for an event, with or without the daily reminder.
alter table public.push_subscriptions
  -- Empty when this browser only wants leave reminders.
  alter column remind_at drop not null,
  add column leave_reminders boolean not null default false,
  -- The leave reminders already sent today ("date start-time event-id"), so each
  -- comes only once.
  add column leave_sent text[] not null default '{}';
