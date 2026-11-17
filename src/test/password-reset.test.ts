import { describe, expect, it } from "vitest";
import { isResetTokenActive, PASSWORD_RESET_TTL_MS } from "../lib/password-reset";

const now = Date.parse("2026-01-01T12:00:00.000Z");

describe("password reset tokens", () => {
  it("keeps a fresh unused token active", () => {
    const expires_at = new Date(now + PASSWORD_RESET_TTL_MS).toISOString();
    expect(isResetTokenActive({ expires_at, used_at: null }, now)).toBe(true);
  });

  it("rejects a token that was already used", () => {
    const expires_at = new Date(now + PASSWORD_RESET_TTL_MS).toISOString();
    expect(isResetTokenActive({ expires_at, used_at: new Date(now).toISOString() }, now)).toBe(
      false,
    );
  });

  it("rejects an expired token", () => {
    const expires_at = new Date(now - 1).toISOString();
    expect(isResetTokenActive({ expires_at, used_at: null }, now)).toBe(false);
  });

  it("rejects an unparsable expiry instead of granting access", () => {
    expect(isResetTokenActive({ expires_at: "not-a-date", used_at: null }, now)).toBe(false);
  });
});
