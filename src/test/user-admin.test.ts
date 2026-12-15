import { describe, expect, it } from "vitest";

import { parseAppError } from "@/lib/errors";
import { userAdminCopy } from "@/lib/i18n/user-admin-copy";
import {
  assertBotQuota,
  DEFAULT_BOT_QUOTA,
  effectiveBotQuota,
  normalizeAdminUsersPage,
  normalizeUserSearch,
  userSearchPattern,
} from "@/lib/user-admin";

describe("effectiveBotQuota", () => {
  it("falls back to the default when the override is missing", () => {
    expect(effectiveBotQuota(null)).toBe(DEFAULT_BOT_QUOTA);
    expect(effectiveBotQuota(undefined)).toBe(DEFAULT_BOT_QUOTA);
  });

  it("keeps an explicit override, including zero", () => {
    expect(effectiveBotQuota(0)).toBe(0);
    expect(effectiveBotQuota(25)).toBe(25);
  });
});

describe("assertBotQuota", () => {
  it("allows an account below its allowance", () => {
    expect(() => assertBotQuota(9, null)).not.toThrow();
    expect(() => assertBotQuota(0, 1)).not.toThrow();
  });

  it("rejects creation once the allowance is reached", () => {
    let error: unknown;
    try {
      assertBotQuota(DEFAULT_BOT_QUOTA, null);
    } catch (err) {
      error = err;
    }
    expect(parseAppError(error)).toEqual({
      code: "botQuotaExceeded",
      params: [String(DEFAULT_BOT_QUOTA)],
    });
  });

  it("treats a zero allowance as no bots at all", () => {
    expect(() => assertBotQuota(0, 0)).toThrow();
    expect(() => assertBotQuota(0, 1)).not.toThrow();
  });
});

describe("userAdminCopy", () => {
  it("uses Russian copy only for the ru locale", () => {
    expect(userAdminCopy("ru").title).toBe("Пользователи");
    expect(userAdminCopy("en").title).toBe("Users");
    expect(userAdminCopy("de").title).toBe("Users");
    expect(userAdminCopy(null).title).toBe("Users");
    expect(userAdminCopy(undefined).title).toBe("Users");
  });

  it("interpolates every count and date placeholder", () => {
    for (const copy of [userAdminCopy("en"), userAdminCopy("ru")]) {
      expect(copy.total(7)).toContain("7");
      expect(copy.page(2, 5)).toContain("2");
      expect(copy.ownedBots(3)).toContain("3");
      expect(copy.sharedBots(4)).toContain("4");
      expect(copy.templates(5)).toContain("5");
      expect(copy.quotaHint(10)).toContain("10");
      expect(copy.quotaPlaceholder(10)).toContain("10");
      expect(copy.quotaDefault(10)).toContain("10");
      expect(copy.quotaNow(11)).toContain("11");
      expect(copy.bannedAt("Jan 1")).toContain("Jan 1");
      expect(copy.hostedLimit(0)).toBeTruthy();
      expect(copy.hostedLimit(3)).toContain("3");
    }
  });
});

describe("normalizeUserSearch", () => {
  it("trims, caps length and ignores non-strings", () => {
    expect(normalizeUserSearch("  Alice  ")).toBe("Alice");
    expect(normalizeUserSearch("x".repeat(200))).toHaveLength(120);
    expect(normalizeUserSearch(undefined)).toBe("");
    expect(normalizeUserSearch(42)).toBe("");
  });
});

describe("userSearchPattern", () => {
  it("escapes LIKE wildcards and lowercases the query", () => {
    expect(userSearchPattern("50%_O\\x")).toBe("%50\\%\\_o\\\\x%");
    expect(userSearchPattern("Alice")).toBe("%alice%");
  });
});

describe("normalizeAdminUsersPage", () => {
  it("turns junk and negative pages into zero", () => {
    expect(normalizeAdminUsersPage(-1)).toBe(0);
    expect(normalizeAdminUsersPage(Number.NaN)).toBe(0);
    expect(normalizeAdminUsersPage("junk")).toBe(0);
    expect(normalizeAdminUsersPage(undefined)).toBe(0);
  });

  it("floors positive pages and caps the ceiling", () => {
    expect(normalizeAdminUsersPage(2.9)).toBe(2);
    expect(normalizeAdminUsersPage(999_999)).toBe(100_000);
  });
});
