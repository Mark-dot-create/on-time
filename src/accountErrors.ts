const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Supabase asks for 6; 8 is a safer minimum for new passwords. */
export const MIN_NEW_PASSWORD_LENGTH = 8;

/** Returns what to fix before asking Supabase, or null when the input is fine. */
export function validateCredentials(
  email: string,
  password: string,
  creatingAccount: boolean,
): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) {
    return "Enter your email address, like name@illinois.edu.";
  }
  if (!password) {
    return "Enter your password.";
  }
  if (creatingAccount && password.length < MIN_NEW_PASSWORD_LENGTH) {
    return `Use a password with at least ${MIN_NEW_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

/** Supabase's sign-in error codes, in words Mark can act on. */
const AUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match an account.",
  email_address_invalid: "That email address doesn't look right.",
  validation_failed: "That email address doesn't look right.",
  user_already_exists:
    "There's already an account with that email. Sign in instead.",
  email_exists: "There's already an account with that email. Sign in instead.",
  weak_password: `Use a password with at least ${MIN_NEW_PASSWORD_LENGTH} characters.`,
  same_password: "That's already your password. Choose a new one.",
  email_not_confirmed:
    "Confirm your email first: check your inbox for the link.",
  over_request_rate_limit: "Too many tries. Wait a minute and try again.",
  over_email_send_rate_limit:
    "Too many emails sent. Wait a few minutes and try again.",
};

const NETWORK_MESSAGE =
  "Couldn't reach the sign-in service. Check your connection and try again.";

/** Turns a Supabase sign-in error into words Mark can act on. */
export function describeAuthError(error: unknown): string {
  if (typeof error !== "object" || error === null) {
    return "Something went wrong. Try again.";
  }
  const { code, name } = error as { code?: unknown; name?: unknown };
  if (name === "AuthRetryableFetchError") {
    return NETWORK_MESSAGE;
  }
  return (
    AUTH_ERROR_MESSAGES[String(code)] ?? "Something went wrong. Try again."
  );
}

/**
 * Like describeAuthError, for typing the signed-in account's password again
 * before deleting it: only the password can be wrong there.
 */
export function describePasswordCheckError(error: unknown): string {
  const code =
    typeof error === "object" && error !== null
      ? (error as { code?: unknown }).code
      : undefined;
  return code === "invalid_credentials"
    ? "That password isn't right."
    : describeAuthError(error);
}
