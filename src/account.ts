import type { User } from "@supabase/supabase-js";
import { requestAccountDeletion } from "./accountDeletion";
import { describeAuthError, describePasswordCheckError } from "./accountErrors";
import { cleanName } from "./calendarTitle";
import { supabase } from "./supabase";

export interface Account {
  uid: string;
  email: string;
  /** Given at sign-up or in settings; "" when there isn't one. */
  name: string;
}

function toAccount(user: User): Account {
  // The name is kept in the account's Supabase user metadata.
  const name: unknown = user.user_metadata?.name;
  return {
    uid: user.id,
    email: user.email ?? "",
    name: typeof name === "string" ? cleanName(name) : "",
  };
}

function sameAccount(a: Account | null, b: Account | null | undefined) {
  return a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
}

/**
 * Calls back now and whenever the signed-in person or their name changes
 * (null when signed out). Routine sign-in refreshes don't count as a change.
 */
export function watchAccount(
  callback: (account: Account | null) => void,
): () => void {
  let last: Account | null | undefined;
  const report = (account: Account | null) => {
    if (sameAccount(account, last)) {
      return;
    }
    last = account;
    callback(account);
  };
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    const account = session ? toAccount(session.user) : null;
    // Supabase asks that other Supabase calls not run inside this callback.
    window.setTimeout(async () => {
      report(account);
      if (event === "INITIAL_SESSION" && account) {
        // The sign-in saved on this device may have an older name, changed on another device.
        const { data: fresh } = await supabase.auth.getUser();
        // Skipped if they signed out (or someone else signed in) meanwhile.
        if (fresh.user && last?.uid === fresh.user.id) {
          report(toAccount(fresh.user));
        }
      }
    }, 0);
  });
  return () => data.subscription.unsubscribe();
}

/**
 * The signed-in account's current sign-in token, which the app's server can
 * check with Supabase (Ask AI needs it); null when signed out.
 */
export async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Calls back when Mark arrives from a password-reset email link. */
export function watchPasswordRecovery(callback: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      window.setTimeout(callback, 0);
    }
  });
  return () => data.subscription.unsubscribe();
}

/** Each of these resolves to a message to show, or null when it worked. */
export async function signIn(
  email: string,
  password: string,
): Promise<string | null> {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  return error ? describeAuthError(error) : null;
}

export async function createAccount(
  email: string,
  password: string,
  name: string,
): Promise<string | null> {
  const cleanedName = cleanName(name);
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: cleanedName ? { data: { name: cleanedName } } : undefined,
  });
  if (error) {
    return describeAuthError(error);
  }
  // Only happens if "Confirm email" is turned on in Supabase.
  return data.session
    ? null
    : "Check your email for a link to confirm your account, then sign in.";
}

export async function sendPasswordReset(email: string): Promise<string | null> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: window.location.origin,
  });
  return error ? describeAuthError(error) : null;
}

export async function setNewPassword(password: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ password });
  return error ? describeAuthError(error) : null;
}

/** Changes the name on the account ("" removes it). */
export async function setAccountName(name: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({
    data: { name: cleanName(name) },
  });
  return error ? describeAuthError(error) : null;
}

export async function signOutOfAccount(): Promise<void> {
  await supabase.auth.signOut();
}

/**
 * Checks the signed-in account's password again, before deleting the account,
 * so someone holding an unlocked device can't. Resolves to a message to show,
 * or null when it's right.
 */
export async function confirmPassword(
  email: string,
  password: string,
): Promise<string | null> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? describePasswordCheckError(error) : null;
}

/** Deletes the signed-in account and everything saved in it, on every device. */
export async function deleteSignedInAccount(): Promise<string | null> {
  return requestAccountDeletion(await accessToken());
}

/**
 * Forgets a deleted account's sign-in on this device. Only here: there's no
 * account left on the server to sign out of.
 */
export async function forgetDeletedAccount(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}
