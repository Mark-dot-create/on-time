import { supabaseConfig } from "../src/supabaseConfig";

/**
 * Ask AI messages each account gets per day (Mark's choice, 2026-11-30), so
 * one account can't use up Google's free AI requests for everyone.
 */
export const ASSISTANT_DAILY_LIMIT = 10;

/** The count starts over at midnight in Champaign. */
const TIME_ZONE = "America/Chicago";

/** Keeps each account's daily count, in the assistant_usage table. */
export interface UsageStore {
  /** Messages already used on `day`. */
  used(userId: string, day: string): Promise<number>;
  /**
   * Counts one message unless `limit` are already used. Returns how many are
   * left after it, or null when none were left.
   */
  use(userId: string, day: string, limit: number): Promise<number | null>;
  /** Gives back a message the AI never answered. */
  giveBack(userId: string, day: string): Promise<void>;
}

/** Today's date in Champaign, as "YYYY-MM-DD". */
export function champaignDay(now = new Date()): string {
  // Canadian English writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * The accounts with no daily limit (Mark's own, by Mark's choice), from the
 * ASSISTANT_UNLIMITED_USERS setting: account ids separated by commas.
 */
export function unlimitedAccounts(setting: string | undefined): Set<string> {
  return new Set(
    (setting ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

/**
 * Reaches the count with the server's secret key. The app itself can't read or
 * change it (see supabase/migrations/20261130000000_assistant_usage.sql).
 */
export function databaseUsageStore(
  secretKey: string,
  fetchFn: typeof fetch = fetch,
): UsageStore {
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetchFn(`${supabaseConfig.url}/rest/v1/${path}`, {
      ...init,
      signal: AbortSignal.timeout(5_000),
      headers: { apikey: secretKey, "Content-Type": "application/json" },
    });
    if (!response.ok) {
      throw new Error(`The database answered ${response.status}`);
    }
    return response;
  };
  const call = (name: string, args: object) =>
    request(`rpc/${name}`, { method: "POST", body: JSON.stringify(args) });
  return {
    async used(userId, day) {
      const response = await request(
        `assistant_usage?select=messages&user_id=eq.${encodeURIComponent(userId)}&day=eq.${day}`,
      );
      const rows = (await response.json()) as { messages: number }[];
      return rows[0]?.messages ?? 0;
    },
    async use(userId, day, limit) {
      const response = await call("use_assistant_message", {
        p_user_id: userId,
        p_day: day,
        p_limit: limit,
      });
      const left: unknown = await response.json();
      return typeof left === "number" ? left : null;
    },
    async giveBack(userId, day) {
      await call("give_back_assistant_message", {
        p_user_id: userId,
        p_day: day,
      });
    },
  };
}
