/**
 * Asks the app's server to delete the signed-in account and everything saved
 * in it (`server/accountApi.ts`). Resolves to a message to show, or null once
 * it's deleted.
 */
export async function requestAccountDeletion(
  accessToken: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  if (!accessToken) {
    return "You're signed out. Sign in again, then delete your account.";
  }
  let response: Response;
  try {
    response = await fetchFn("/api/delete-account", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    return "Couldn't reach the app's server. Check your connection and try again.";
  }
  return response.ok
    ? null
    : "Couldn't delete your account just now, so it's still there. Try again in a minute.";
}
