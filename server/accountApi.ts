import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "../src/supabaseConfig";
import { sendJson } from "./http";
import {
  checkAccount,
  signedInAccount,
  type AccountCheck,
  type ServerAnswer,
} from "./signedIn";

/** What deleting an account needs, swapped for stand-ins in tests. */
export interface DeleteAccountServices {
  checkAccount: (accessToken: string) => Promise<AccountCheck>;
  /**
   * Deletes the account from Supabase, resolving to whether it worked. Null
   * when the server has no secret key, so it can't delete accounts.
   */
  deleteUser: ((userId: string) => Promise<boolean>) | null;
}

/**
 * POST /api/delete-account deletes the signed-in account. Every table keeps
 * its rows under the account (`on delete cascade`), so the calendar,
 * reminders, and Ask AI counts go with it. The app checks the password
 * before asking; here the sign-in token says whose account it is, so no one
 * can name someone else's.
 */
export async function deleteAccount(
  method: string | undefined,
  authorization: string | undefined,
  services: DeleteAccountServices,
): Promise<ServerAnswer> {
  if (method !== "POST") {
    return { status: 405, body: { error: "use-post" } };
  }
  const account = await signedInAccount(authorization, services.checkAccount);
  if ("refusal" in account) {
    return account.refusal;
  }
  if (!services.deleteUser) {
    return { status: 503, body: { error: "delete-unavailable" } };
  }
  return (await services.deleteUser(account.userId))
    ? { status: 200, body: { deleted: true } }
    : { status: 502, body: { error: "delete-failed" } };
}

/** Deletes accounts through Supabase's admin API, with the server's secret key. */
export function supabaseAccountDeleter(
  secretKey: string,
  fetchFn: typeof fetch = fetch,
): (userId: string) => Promise<boolean> {
  const admin = createClient(supabaseConfig.url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: fetchFn },
  });
  return async (userId) => {
    try {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) {
        // The account id stays out of the log.
        console.error(
          `Couldn't delete an account: ${error.status} ${error.code}`,
        );
      }
      return !error;
    } catch {
      console.error("Couldn't reach Supabase to delete an account");
      return false;
    }
  };
}

/** Handles /api/delete-account, on Vercel and in the dev server. */
export async function handleDeleteAccountRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const secretKey = process.env.SUPABASE_SECRET_KEY ?? "";
  const answer = await deleteAccount(
    request.method,
    request.headers.authorization,
    {
      checkAccount,
      deleteUser: secretKey ? supabaseAccountDeleter(secretKey) : null,
    },
  );
  sendJson(response, answer.status, answer.body);
}
