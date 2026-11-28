import { describe, expect, it } from "vitest";
import { parseAppError } from "../lib/errors";
import {
  HOSTING_TOKEN_RE,
  defaultResourceLimits,
  hostingTokenCandidates,
  hostingTokenName,
  normalizeHostingMode,
  normalizeHostingToken,
  restartDelayMs,
  RESTART_MAX_MS,
} from "../lib/hosting";
import { DEFAULT_APP_SETTINGS, normalizeAppSettings } from "../lib/app-settings";
import { effectivePlan, hostedBotLimit, parsePromoEmails } from "../lib/plans";

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return parseAppError(err)?.code;
  }
  return undefined;
}

describe("plan hosted bot limits", () => {
  it("enforces the advertised limits per plan", () => {
    expect(hostedBotLimit("free")).toBe(1);
    expect(hostedBotLimit("pro")).toBe(10);
  });

  it("falls back to the free limit for unknown or missing plans", () => {
    expect(hostedBotLimit(undefined)).toBe(1);
    expect(hostedBotLimit(null)).toBe(1);
    expect(hostedBotLimit("enterprise")).toBe(1);
  });

  it("grants Pro to promo emails without payment", () => {
    expect(effectivePlan("free", "owner@example.com", "owner@example.com")).toBe("pro");
    expect(effectivePlan("free", "OWNER@example.com", "other@example.com, owner@example.com")).toBe(
      "pro",
    );
    expect(effectivePlan(null, "stranger@example.com", "owner@example.com")).toBe("free");
  });

  it("keeps a stored Pro plan and ignores a blank promo list", () => {
    expect(effectivePlan("pro", "owner@example.com", "")).toBe("pro");
    expect(effectivePlan("free", "owner@example.com", undefined)).toBe("free");
  });

  it("parses the promo allowlist from commas, semicolons and whitespace", () => {
    expect([...parsePromoEmails(" a@x.com, b@x.com;c@x.com\nd@x.com ")]).toEqual([
      "a@x.com",
      "b@x.com",
      "c@x.com",
      "d@x.com",
    ]);
    expect(parsePromoEmails("  ").size).toBe(0);
  });
});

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

describe("hosting restart backoff", () => {
  it("doubles from 2s and caps at one minute", () => {
    expect(restartDelayMs(0)).toBe(2_000);
    expect(restartDelayMs(1)).toBe(4_000);
    expect(restartDelayMs(2)).toBe(8_000);
    expect(restartDelayMs(3)).toBe(16_000);
    expect(restartDelayMs(4)).toBe(32_000);
    expect(restartDelayMs(5)).toBe(RESTART_MAX_MS);
    expect(restartDelayMs(20)).toBe(RESTART_MAX_MS);
  });

  it("treats malformed attempt counts as the first retry", () => {
    expect(restartDelayMs(-3)).toBe(2_000);
    expect(restartDelayMs(1.9)).toBe(4_000);
  });
});

describe("hosting delivery mode", () => {
  it("accepts webhook only for Telegram", () => {
    expect(normalizeHostingMode("webhook", "telegram")).toBe("webhook");
    expect(normalizeHostingMode("webhook", "discord")).toBe("polling");
    expect(normalizeHostingMode("polling", "telegram")).toBe("polling");
    expect(normalizeHostingMode(undefined, "telegram")).toBe("polling");
    expect(normalizeHostingMode("invalid", "telegram")).toBe("polling");
  });
});

describe("app settings", () => {
  it("falls back to defaults for missing or malformed input", () => {
    expect(normalizeAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings({ hosting: "nope" })).toEqual(DEFAULT_APP_SETTINGS);
  });

  it("keeps valid values and clamps out-of-range numbers", () => {
    const parsed = normalizeAppSettings({
      hosting: {
        telegramMemoryMb: 9999,
        healthCheckMs: 1,
        logRotateFiles: 4,
        webhookEnabled: false,
      },
      pythonPath: "  python3.12 ",
      promoProEmails: " owner@example.com ",
    });
    expect(parsed.hosting.telegramMemoryMb).toBe(4096);
    expect(parsed.hosting.healthCheckMs).toBe(5_000);
    expect(parsed.hosting.logRotateFiles).toBe(4);
    expect(parsed.hosting.webhookEnabled).toBe(false);
    expect(parsed.pythonPath).toBe("python3.12");
    expect(parsed.promoProEmails).toBe("owner@example.com");
  });
});

describe("hosting resource defaults", () => {
  it("gives Discord more memory than Telegram", () => {
    expect(defaultResourceLimits("discord").memoryMb).toBeGreaterThan(
      defaultResourceLimits("telegram").memoryMb,
    );
    expect(defaultResourceLimits("telegram").cpuPercent).toBeGreaterThan(0);
    expect(defaultResourceLimits("unknown")).toEqual(defaultResourceLimits("telegram"));
  });
});
