-- On Time: Ask AI's daily limit. Counts each account's Ask AI messages per day,
-- so one account can't use up Google's free AI requests for everyone.
create table public.assistant_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The day in Champaign (America/Chicago), when the count starts over.
  day date not null,
  messages integer not null default 0 check (messages >= 0),
  primary key (user_id, day)
);

-- Only the server touches the count, with its secret key (service_role). With
-- row-level security on and no rules for anyone else, the app can't read or
-- change it, so nobody can reset their own count.
alter table public.assistant_usage enable row level security;
revoke all on public.assistant_usage from anon, authenticated;
grant select, insert, update on public.assistant_usage to service_role;

-- Counts one message for an account on a day, unless `p_limit` are already
-- used. Returns how many are left after this one, or null when none were left.
-- Done in one step, so two messages sent at once can't both slip past the limit.
create function public.use_assistant_message(
  p_user_id uuid,
  p_day date,
  p_limit integer
) returns integer
language sql
as $$
  insert into public.assistant_usage as usage (user_id, day, messages)
  select p_user_id, p_day, 1
  where p_limit > 0
  on conflict (user_id, day) do update
    set messages = usage.messages + 1
    where usage.messages < p_limit
  returning p_limit - usage.messages;
$$;

-- Gives back a message the AI never answered (Google busy or unreachable).
create function public.give_back_assistant_message(p_user_id uuid, p_day date)
returns void
language sql
as $$
  update public.assistant_usage
  set messages = messages - 1
  where user_id = p_user_id and day = p_day and messages > 0;
$$;

-- New functions can be run by anyone unless taken away, so only the server may.
revoke execute on function public.use_assistant_message(uuid, date, integer)
  from public, anon, authenticated;
revoke execute on function public.give_back_assistant_message(uuid, date)
  from public, anon, authenticated;
grant execute on function public.use_assistant_message(uuid, date, integer)
  to service_role;
grant execute on function public.give_back_assistant_message(uuid, date)
  to service_role;
