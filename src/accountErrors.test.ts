import { describe, expect, it } from "vitest";
import {
  describeAuthError,
  describePasswordCheckError,
  validateCredentials,
} from "./accountErrors";

describe("validateCredentials", () => {
  it("accepts a normal email and password", () => {
    expect(validateCredentials("mark@illinois.edu", "goodpass1", true)).toBe(
      null,
    );
  });

  it("asks for a real email address", () => {
    expect(validateCredentials("mark", "goodpass1", false)).toMatch(/email/);
    expect(validateCredentials("  ", "goodpass1", false)).toMatch(/email/);
  });

  it("asks for a password", () => {
    expect(validateCredentials("mark@illinois.edu", "", false)).toBe(
      "Enter your password.",
    );
  });

  it("needs a longer password only when creating an account", () => {
    expect(validateCredentials("mark@illinois.edu", "short", true)).toMatch(
      /at least 8/,
    );
    expect(validateCredentials("mark@illinois.edu", "short", false)).toBe(null);
  });
});

describe("describeAuthError", () => {
  it("explains wrong sign-in details without saying which part was wrong", () => {
    expect(describeAuthError({ code: "invalid_credentials" })).toBe(
      "That email and password don't match an account.",
    );
  });

  it("points to signing in when the email already has an account", () => {
    expect(describeAuthError({ code: "user_already_exists" })).toMatch(
      /Sign in instead/,
    );
  });

  it("says when the sign-in service can't be reached", () => {
    expect(describeAuthError({ name: "AuthRetryableFetchError" })).toMatch(
      /Check your connection/,
    );
  });

  it("falls back to a general message for anything else", () => {
    expect(describeAuthError(new Error("boom"))).toBe(
      "Something went wrong. Try again.",
    );
  });
});

describe("describePasswordCheckError", () => {
  it("says the password is wrong, since the email is the signed-in one", () => {
    expect(describePasswordCheckError({ code: "invalid_credentials" })).toBe(
      "That password isn't right.",
    );
  });

  it("explains other problems the same way as signing in", () => {
    expect(
      describePasswordCheckError({ code: "over_request_rate_limit" }),
    ).toMatch(/Too many tries/);
  });
});
