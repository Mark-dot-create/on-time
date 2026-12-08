import { describe, expect, it, vi } from "vitest";
import {
  deleteAccount,
  supabaseAccountDeleter,
  type DeleteAccountServices,
} from "./accountApi";
import type { AccountCheck } from "./signedIn";

/** Stand-ins: "good" is Mark's sign-in, anything else isn't a sign-in. */
function services(
  deleteUser: DeleteAccountServices["deleteUser"] = vi.fn(async () => true),
): DeleteAccountServices {
  return {
    checkAccount: async (token): Promise<AccountCheck> =>
      token === "good"
        ? { status: "signed-in", userId: "mark" }
        : { status: "not-signed-in" },
    deleteUser,
  };
}

describe("deleting an account", () => {
  it("deletes the account the sign-in belongs to", async () => {
    const deleteUser = vi.fn(async () => true);
    expect(
      await deleteAccount("POST", "Bearer good", services(deleteUser)),
    ).toEqual({ status: 200, body: { deleted: true } });
    expect(deleteUser).toHaveBeenCalledWith("mark");
  });

  it("deletes nothing without a real sign-in", async () => {
    const deleteUser = vi.fn(async () => true);
    expect(
      await deleteAccount("POST", undefined, services(deleteUser)),
    ).toMatchObject({ status: 401 });
    expect(
      await deleteAccount("POST", "Bearer forged", services(deleteUser)),
    ).toMatchObject({ status: 401 });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("only deletes on POST, so opening the address in a browser does nothing", async () => {
    const deleteUser = vi.fn(async () => true);
    expect(
      await deleteAccount("GET", "Bearer good", services(deleteUser)),
    ).toMatchObject({ status: 405 });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("says so when Supabase doesn't delete it, or the server has no key", async () => {
    expect(
      await deleteAccount(
        "POST",
        "Bearer good",
        services(async () => false),
      ),
    ).toEqual({ status: 502, body: { error: "delete-failed" } });
    expect(await deleteAccount("POST", "Bearer good", services(null))).toEqual({
      status: 503,
      body: { error: "delete-unavailable" },
    });
  });
});

describe("Supabase's admin API", () => {
  /** Supabase account ids are UUIDs; the library refuses anything else. */
  const ACCOUNT_ID = "6f1c2a3b-1234-4abc-8def-0123456789ab";

  it("deletes that one account, with the server's secret key", async () => {
    const supabase = vi.fn<typeof fetch>(async () => new Response("{}"));
    expect(
      await supabaseAccountDeleter("sb_secret_test", supabase)(ACCOUNT_ID),
    ).toBe(true);
    const [url, init] = supabase.mock.calls[0];
    expect(String(url)).toMatch(
      /\.supabase\.co\/auth\/v1\/admin\/users\/[0-9a-f-]{36}$/,
    );
    expect(init?.method).toBe("DELETE");
    const headers = new Headers(init?.headers);
    expect(headers.get("apikey")).toBe("sb_secret_test");
  });

  it("reports a refusal or an unreachable Supabase as not deleted", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const refused = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ code: "user_not_found" }), {
          status: 404,
        }),
    );
    expect(await supabaseAccountDeleter("key", refused)(ACCOUNT_ID)).toBe(
      false,
    );
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await supabaseAccountDeleter("key", offline)(ACCOUNT_ID)).toBe(
      false,
    );
    expect(errorLog.mock.calls.join(" ")).not.toContain(ACCOUNT_ID);
    errorLog.mockRestore();
  });
});
