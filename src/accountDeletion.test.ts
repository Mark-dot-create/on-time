import { describe, expect, it, vi } from "vitest";
import { requestAccountDeletion } from "./accountDeletion";

describe("asking the server to delete the account", () => {
  it("sends the sign-in, and is done when the server says deleted", async () => {
    const server = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ deleted: true })),
    );
    expect(await requestAccountDeletion("token-1", server)).toBeNull();
    const [url, init] = server.mock.calls[0];
    expect(url).toBe("/api/delete-account");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer token-1",
    );
  });

  it("says the account is still there when the server couldn't delete it", async () => {
    const refused = vi.fn<typeof fetch>(
      async () => new Response("{}", { status: 502 }),
    );
    expect(await requestAccountDeletion("token-1", refused)).toMatch(
      /still there/,
    );
  });

  it("says to check the connection when the server can't be reached", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await requestAccountDeletion("token-1", offline)).toMatch(
      /connection/,
    );
  });

  it("asks to sign in again when there's no sign-in to send", async () => {
    const server = vi.fn<typeof fetch>();
    expect(await requestAccountDeletion(null, server)).toMatch(/Sign in/);
    expect(server).not.toHaveBeenCalled();
  });
});
