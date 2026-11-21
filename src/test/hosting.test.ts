import { describe, expect, it } from "vitest";
import { parseAppError } from "../lib/errors";
import {
  HOSTING_TOKEN_RE,
  hostingTokenCandidates,
  hostingTokenName,
  normalizeHostingToken,
} from "../lib/hosting";

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return parseAppError(err)?.code;
  }
  return undefined;
}

describe("hosting token helpers", () => {
  it("picks the env var name the generated bot reads", () => {
    expect(hostingTokenName("telegram")).toBe("BOT_TOKEN");
    expect(hostingTokenName("discord")).toBe("DISCORD_TOKEN");
    expect(hostingTokenName("unknown")).toBe("BOT_TOKEN");
  });

  it("provides fallback candidate names for telegram and discord tokens", () => {
    expect(hostingTokenCandidates("telegram")).toContain("BOT_TOKEN");
    expect(hostingTokenCandidates("telegram")).toContain("TELEGRAM_BOT_TOKEN");
    expect(hostingTokenCandidates("telegram")).toContain("TELEGRAM_TOKEN");
    expect(hostingTokenCandidates("discord")).toContain("DISCORD_TOKEN");
    expect(hostingTokenCandidates("discord")).toContain("DISCORD_BOT_TOKEN");
  });

  it("treats a missing or blank token as 'use the stored secret'", () => {
    expect(normalizeHostingToken(undefined)).toBeUndefined();
    expect(normalizeHostingToken(null)).toBeUndefined();
    expect(normalizeHostingToken("")).toBeUndefined();
    expect(normalizeHostingToken("   ")).toBeUndefined();
  });

  it("trims and accepts real-looking Telegram and Discord tokens", () => {
    const telegram = "123456789:AAHfoo_bar-bazQUUX0123456789";
    expect(normalizeHostingToken(`  ${telegram}  `)).toBe(telegram);
    expect(normalizeHostingToken("MTAxOQ.GaBcDe.FgHiJkLmNoPqRsTuVwXyZ012345")).toBe(
      "MTAxOQ.GaBcDe.FgHiJkLmNoPqRsTuVwXyZ012345",
    );
  });

  it("rejects tokens that could break .env or are obviously malformed", () => {
    expect(errorCode(() => normalizeHostingToken("short"))).toBe("invalidHostingToken");
    expect(errorCode(() => normalizeHostingToken("1234567890 abcdef"))).toBe("invalidHostingToken");
    expect(errorCode(() => normalizeHostingToken("1234567890\nBOT_TOKEN=x"))).toBe(
      "invalidHostingToken",
    );
    expect(errorCode(() => normalizeHostingToken(42))).toBe("invalidHostingToken");
  });

  it("allows 10 to 512 safe characters", () => {
    expect(HOSTING_TOKEN_RE.test("a".repeat(10))).toBe(true);
    expect(HOSTING_TOKEN_RE.test("a".repeat(9))).toBe(false);
    expect(HOSTING_TOKEN_RE.test("a".repeat(513))).toBe(false);
  });
});
