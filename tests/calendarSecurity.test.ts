// Runs the real database setup (supabase/migrations) in PGlite, a Postgres
// that runs inside the tests, with a small stand-in for Supabase's sign-in
// pieces, and checks that people can only reach their own calendar and reminders.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const readMigration = (name: string) =>
  readFileSync(
    new URL(`../supabase/migrations/${name}`, import.meta.url),
    "utf8",
  );
const MIGRATION = readMigration("20261022000000_calendars.sql");
const REMINDERS_MIGRATION = readMigration(
  "20261106000000_push_subscriptions.sql",
);
const LEAVE_REMINDERS_MIGRATION = readMigration(
  "20261109000000_leave_reminders.sql",
);
const ASSISTANT_USAGE_MIGRATION = readMigration(
  "20261130000000_assistant_usage.sql",
);

/** Just enough of Supabase for the migration and its rules to run. */
const SUPABASE_STAND_IN = `
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  -- Supabase's auth.uid() is the signed-in person's id from their sign-in token.
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
`;

const MARK = "11111111-1111-1111-1111-111111111111";
const SOMEONE_ELSE = "22222222-2222-2222-2222-222222222222";
/** Has an account but no calendar yet. */
const NEW_PERSON = "33333333-3333-3333-3333-333333333333";

let db: PGlite;

/** Runs `sql` as a signed-in person, or with null as a visitor who isn't. */
async function as<T>(
  userId: string | null,
  sql: string,
  params: unknown[] = [],
) {
  await db.exec(
    userId
      ? `set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`
      : `set role anon; select set_config('request.jwt.claim.sub', '', false);`,
  );
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}

/** Runs `sql` as the app's server, with its secret key. */
async function asServer<T>(sql: string, params: unknown[] = []) {
  await db.exec("set role service_role;");
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}

describe("calendar security (row-level security)", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_STAND_IN);
    await db.exec(MIGRATION);
    await db.exec(REMINDERS_MIGRATION);
    await db.exec(LEAVE_REMINDERS_MIGRATION);
    await db.exec(ASSISTANT_USAGE_MIGRATION);
    await db.query(
      "insert into auth.users (id, email) values ($1, $2), ($3, $4), ($5, $6)",
      [
        MARK,
        "mark@example.com",
        SOMEONE_ELSE,
        "someone@example.com",
        NEW_PERSON,
        "new@example.com",
      ],
    );
    await as(
      MARK,
      "insert into public.calendars (user_id, data) values ($1, $2)",
      [MARK, JSON.stringify({ events: [{ title: "ECON 202" }] })],
    );
  });

  it("lets a person read and change their own calendar", async () => {
    const read = await as(MARK, "select data from public.calendars");
    expect(read.rows).toHaveLength(1);
    const changed = await as(
      MARK,
      "update public.calendars set data = '{}' where user_id = $1",
      [MARK],
    );
    expect(changed.affectedRows).toBe(1);
  });

  it("shows another person nothing of it", async () => {
    const read = await as(
      SOMEONE_ELSE,
      "select data from public.calendars where user_id = $1",
      [MARK],
    );
    expect(read.rows).toHaveLength(0);
  });

  it("doesn't let another person change it", async () => {
    const changed = await as(
      SOMEONE_ELSE,
      "update public.calendars set data = '{}' where user_id = $1",
      [MARK],
    );
    expect(changed.affectedRows).toBe(0);
  });

  it("doesn't let another person make a calendar under someone else's id", async () => {
    await expect(
      as(
        SOMEONE_ELSE,
        "insert into public.calendars (user_id, data) values ($1, '{}')",
        [NEW_PERSON],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("keeps visitors who aren't signed in out entirely", async () => {
    await expect(as(null, "select data from public.calendars")).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("reminder security (row-level security)", () => {
  const ADD_REMINDER = `insert into public.push_subscriptions
    (endpoint, user_id, p256dh, auth, remind_at, time_zone)
    values ($1, $2, 'key', 'secret', $3, 'America/Chicago')`;
  const MARKS_PHONE = "https://web.push.apple.com/marks-phone";

  beforeAll(async () => {
    await as(MARK, ADD_REMINDER, [MARKS_PHONE, MARK, "20:00"]);
  });

  it("lets a person see and change their own reminder", async () => {
    const read = await as(
      MARK,
      "select remind_at from public.push_subscriptions",
    );
    expect(read.rows).toEqual([{ remind_at: "20:00" }]);
    const changed = await as(
      MARK,
      "update public.push_subscriptions set remind_at = '21:00' where endpoint = $1",
      [MARKS_PHONE],
    );
    expect(changed.affectedRows).toBe(1);
  });

  it("hides it from another person, who can't change or remove it", async () => {
    const read = await as(
      SOMEONE_ELSE,
      "select endpoint from public.push_subscriptions",
    );
    expect(read.rows).toHaveLength(0);
    const changed = await as(
      SOMEONE_ELSE,
      "update public.push_subscriptions set remind_at = '03:00' where endpoint = $1",
      [MARKS_PHONE],
    );
    expect(changed.affectedRows).toBe(0);
    const removed = await as(
      SOMEONE_ELSE,
      "delete from public.push_subscriptions where endpoint = $1",
      [MARKS_PHONE],
    );
    expect(removed.affectedRows).toBe(0);
  });

  it("doesn't let another person add a reminder under someone else's id", async () => {
    await expect(
      as(SOMEONE_ELSE, ADD_REMINDER, ["https://example.com/x", MARK, "20:00"]),
    ).rejects.toThrow(/row-level security/);
  });

  it("keeps visitors who aren't signed in out entirely", async () => {
    await expect(
      as(null, "select endpoint from public.push_subscriptions"),
    ).rejects.toThrow(/permission denied/);
  });

  it("refuses a reminder time that isn't a real time", async () => {
    await expect(
      as(MARK, ADD_REMINDER, ["https://web.push.apple.com/bad", MARK, "25:00"]),
    ).rejects.toThrow(/check constraint/);
  });

  it("allows leave reminders without a daily reminder, off until turned on", async () => {
    const LEAVE_ONLY = "https://web.push.apple.com/leave-only";
    await as(MARK, ADD_REMINDER, [LEAVE_ONLY, MARK, null]);
    const read = await as(
      MARK,
      "select remind_at, leave_reminders, leave_sent from public.push_subscriptions where endpoint = $1",
      [LEAVE_ONLY],
    );
    expect(read.rows).toEqual([
      { remind_at: null, leave_reminders: false, leave_sent: [] },
    ]);
    await as(
      MARK,
      "delete from public.push_subscriptions where endpoint = $1",
      [LEAVE_ONLY],
    );
  });

  it("lets the server's secret key remember which leave reminders it sent", async () => {
    const changed = await asServer(
      "update public.push_subscriptions set leave_sent = $1 where endpoint = $2",
      [["2026-11-09 11:00 e1"], MARKS_PHONE],
    );
    expect(changed.affectedRows).toBe(1);
  });

  it("lets the server's secret key read what it needs to send reminders", async () => {
    const browsers = await asServer(
      "select endpoint from public.push_subscriptions",
    );
    const calendars = await asServer("select user_id from public.calendars");
    expect(browsers.rows).toHaveLength(1);
    expect(calendars.rows.length).toBeGreaterThan(0);
  });
});

describe("Ask AI's daily count", () => {
  const USE = "select public.use_assistant_message($1, $2, $3) as left";
  const GIVE_BACK = "select public.give_back_assistant_message($1, $2)";
  const use = async (userId: string, day: string, limit = 10) =>
    (await asServer<{ left: number | null }>(USE, [userId, day, limit])).rows[0]
      .left;

  it("counts down from the limit, then refuses until the next day", async () => {
    const day = "2026-12-01";
    const left = [];
    for (let message = 0; message < 10; message += 1) {
      left.push(await use(SOMEONE_ELSE, day));
    }
    expect(left).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(await use(SOMEONE_ELSE, day)).toBeNull();
    expect(await use(SOMEONE_ELSE, day)).toBeNull();
    // A refused message doesn't count, so the next day starts fresh.
    const count = await asServer<{ messages: number }>(
      "select messages from public.assistant_usage where user_id = $1 and day = $2",
      [SOMEONE_ELSE, day],
    );
    expect(count.rows).toEqual([{ messages: 10 }]);
    expect(await use(SOMEONE_ELSE, "2026-12-02")).toBe(9);
  });

  it("keeps each account's count separate", async () => {
    const day = "2026-12-03";
    expect(await use(SOMEONE_ELSE, day)).toBe(9);
    expect(await use(NEW_PERSON, day)).toBe(9);
    expect(await use(NEW_PERSON, day)).toBe(8);
  });

  it("gives back a message the AI never answered, but never below zero", async () => {
    const day = "2026-12-04";
    expect(await use(NEW_PERSON, day)).toBe(9);
    await asServer(GIVE_BACK, [NEW_PERSON, day]);
    await asServer(GIVE_BACK, [NEW_PERSON, day]);
    expect(await use(NEW_PERSON, day)).toBe(9);
  });

  it("doesn't let the app read, change, or use up the count itself", async () => {
    await expect(
      as(MARK, "select messages from public.assistant_usage"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(MARK, "delete from public.assistant_usage where user_id = $1", [MARK]),
    ).rejects.toThrow(/permission denied/);
    await expect(as(MARK, USE, [MARK, "2026-12-05", 1000])).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(MARK, GIVE_BACK, [MARK, "2026-12-05"])).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(null, USE, [MARK, "2026-12-05", 1000])).rejects.toThrow(
      /permission denied/,
    );
  });
});
