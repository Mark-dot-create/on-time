// Checks the sign-in the app sends with a request to its server, for the
// server functions that only signed-in accounts may use.
import { supabaseConfig } from "../src/supabaseConfig";

/** What Supabase says about a sign-in sent with a request. */
export type AccountCheck =
  | { status: "signed-in"; userId: string }
  | { status: "not-signed-in" }
  | { status: "unreachable" };

/**
 * Asks Supabase whether `accessToken` is a real, current sign-in to the app.
 * It answers for the app's own accounts only, so a token from anywhere else
 * fails.
 */
export async function checkAccount(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<AccountCheck> {
  try {
    const response = await fetchFn(`${supabaseConfig.url}/auth/v1/user`, {
      signal: AbortSignal.timeout(5_000),
      headers: {
        apikey: supabaseConfig.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!response.ok) {
      return { status: "not-signed-in" };
    }
    const user = (await response.json()) as { id?: unknown };
    return typeof user.id === "string" && user.id
      ? { status: "signed-in", userId: user.id }
      : { status: "not-signed-in" };
  } catch {
    return { status: "unreachable" };
  }
}

/** A status and JSON body for the server to send back. */
export interface ServerAnswer {
  status: number;
  body: object;
}

/**
 * For server functions only signed-in accounts may use: Ask AI (Mark's choice,
 * so strangers with the app's link can't use up its free Gemini requests) and
 * deleting an account. The app sends the account's sign-in token, and this
 * lets the request through only when Supabase vouches for it. Returns the
 * account's id, or what to answer.
 */
export async function signedInAccount(
  authorization: string | undefined,
  check: (accessToken: string) => Promise<AccountCheck> = checkAccount,
): Promise<{ userId: string } | { refusal: ServerAnswer }> {
  const signInNeeded = {
    refusal: { status: 401, body: { error: "sign-in-needed" } },
  };
  const accessToken = /^Bearer (\S+)$/.exec(authorization ?? "")?.[1];
  if (!accessToken) {
    return signInNeeded;
  }
  const result = await check(accessToken);
  if (result.status === "unreachable") {
    return {
      refusal: { status: 503, body: { error: "account-check-unavailable" } },
    };
  }
  return result.status === "signed-in"
    ? { userId: result.userId }
    : signInNeeded;
}
