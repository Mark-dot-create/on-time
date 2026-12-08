import { describe, expect, it, vi } from "vitest";
import {
  champaignDay,
  databaseUsageStore,
  unlimitedAccounts,
} from "./assistantUsage";

describe("the day the count belongs to", () => {
  it("is the date in Champaign, which can differ from UTC's", () => {
    // 11:30 pm in Champaign on Dec 1 is already Dec 2 in UTC.
    expect(champaignDay(new Date("2026-12-02T05:30:00Z"))).toBe("2026-12-01");
    expect(champaignDay(new Date("2026-12-02T06:00:00Z"))).toBe("2026-12-02");
  });
});

describe("accounts with no limit", () => {
  it("reads account ids separated by commas, ignoring spaces and blanks", () => {
    expect(unlimitedAccounts(" a1 , b2,,")).toEqual(new Set(["a1", "b2"]));
    expect(unlimitedAccounts(undefined).size).toBe(0);
  });
});

describe("the count in Supabase", () => {
  it("counts a message with the database function, using the secret key", async () => {
    const database = vi.fn<typeof fetch>(async () => new Response("7"));
    const store = databaseUsageStore("secret", database);
    expect(await store.use("user-1", "2026-12-01", 10)).toBe(7);
    const [url, init] = database.mock.calls[0];
    expect(String(url)).toMatch(/\/rest\/v1\/rpc\/use_assistant_message$/);
    expect(new Headers(init?.headers).get("apikey")).toBe("secret");
    expect(JSON.parse(String(init?.body))).toEqual({
      p_user_id: "user-1",
      p_day: "2026-12-01",
      p_limit: 10,
    });
  });

  it("says none are left when the function answers null", async () => {
    const store = databaseUsageStore(
      "secret",
      vi.fn<typeof fetch>(async () => new Response("null")),
    );
    expect(await store.use("user-1", "2026-12-01", 10)).toBeNull();
  });

  it("reads today's count, or 0 before the first message", async () => {
    const used = databaseUsageStore(
      "secret",
      vi.fn<typeof fetch>(async () => new Response('[{"messages":4}]')),
    );
    expect(await used.used("user-1", "2026-12-01")).toBe(4);
    const none = databaseUsageStore(
      "secret",
      vi.fn<typeof fetch>(async () => new Response("[]")),
    );
    expect(await none.used("user-1", "2026-12-01")).toBe(0);
  });

  it("fails loudly when the database refuses, so the server can say so", async () => {
    const store = databaseUsageStore(
      "wrong",
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 401 })),
    );
    await expect(store.use("user-1", "2026-12-01", 10)).rejects.toThrow(/401/);
  });
});
