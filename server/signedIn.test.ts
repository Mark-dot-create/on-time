import { describe, expect, it, vi } from "vitest";
import { checkAccount, signedInAccount, type AccountCheck } from "./signedIn";

describe("only signed-in accounts get through", () => {
  const signedIn = async (): Promise<AccountCheck> => ({
    status: "signed-in",
    userId: "mark",
  });

  it("turns away a request with no sign-in, without asking Supabase", async () => {
    const check = vi.fn(signedIn);
    const refusal = { status: 401, body: { error: "sign-in-needed" } };
    expect(await signedInAccount(undefined, check)).toEqual({ refusal });
    expect(await signedInAccount("Bearer ", check)).toEqual({ refusal });
    expect(check).not.toHaveBeenCalled();
  });

  it("lets a real sign-in through, and turns away one Supabase doesn't vouch for", async () => {
    expect(await signedInAccount("Bearer good", signedIn)).toEqual({
      userId: "mark",
    });
    expect(
      await signedInAccount("Bearer forged", async () => ({
        status: "not-signed-in",
      })),
    ).toEqual({
      refusal: { status: 401, body: { error: "sign-in-needed" } },
    });
  });

  it("says so when Supabase can't be reached, instead of blaming the sign-in", async () => {
    expect(
      await signedInAccount("Bearer good", async () => ({
        status: "unreachable",
      })),
    ).toEqual({
      refusal: { status: 503, body: { error: "account-check-unavailable" } },
    });
  });
});

describe("checking a sign-in with Supabase", () => {
  it("asks the app's own Supabase project, with the sign-in token", async () => {
    const supabase = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ id: "mark", email: "m@x" })),
    );
    expect(await checkAccount("token-1", supabase)).toEqual({
      status: "signed-in",
      userId: "mark",
    });
    const [url, init] = supabase.mock.calls[0];
    expect(String(url)).toMatch(/\.supabase\.co\/auth\/v1\/user$/);
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer token-1",
    );
  });

  it("counts a refused or empty answer as not signed in", async () => {
    const refused = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 401 }),
    );
    expect(await checkAccount("old", refused)).toEqual({
      status: "not-signed-in",
    });
    const empty = vi.fn<typeof fetch>(async () => new Response("{}"));
    expect(await checkAccount("odd", empty)).toEqual({
      status: "not-signed-in",
    });
  });

  it("says it couldn't reach Supabase when the request fails", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await checkAccount("token", offline)).toEqual({
      status: "unreachable",
    });
  });
});
