-- On Time: one row per person holding their whole calendar (classes, their
-- own events, homework, apartment, Canvas link) as JSON. The accounts
-- themselves are in Supabase's auth.users table, in this same database.
create table public.calendars (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  -- Which open copy of the app saved last, so it can skip its own echo.
  device_id text,
  updated_at timestamptz not null default now()
);

-- Row-level security: every query only sees the rows these rules allow.
alter table public.calendars enable row level security;

create policy "Read your own calendar"
  on public.calendars for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Create your own calendar"
  on public.calendars for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Change your own calendar"
  on public.calendars for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Signed-in people may use the table (still limited to their own row by the
-- rules above); visitors who aren't signed in may not use it at all.
grant select, insert, update on public.calendars to authenticated;
revoke all on public.calendars from anon;

-- Live sync: tell each person's other devices when their row changes.
alter publication supabase_realtime add table public.calendars;
