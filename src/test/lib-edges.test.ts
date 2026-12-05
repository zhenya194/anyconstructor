import { describe, expect, it } from "vitest";

import { DEFAULT_APP_SETTINGS, normalizeAppSettings } from "@/lib/app-settings";
import { LOGIN_EMAIL_LIMIT, PASSWORD_CHANGE_LIMIT, nextRateDecision } from "@/lib/auth-rate";
import { APP_ERROR_PREFIX, appError, parseAppError } from "@/lib/errors";

describe("appError / parseAppError", () => {
  it("encodes codes without params", () => {
    const err = appError("unauthorized");
    expect(err.message).toBe(`${APP_ERROR_PREFIX}unauthorized`);
    expect(parseAppError(err)).toEqual({ code: "unauthorized", params: [] });
  });

  it("encodes numeric and string params", () => {
    const err = appError("rateLimited", 30, "min");
    expect(err.message).toBe(`${APP_ERROR_PREFIX}rateLimited:30,min`);
    expect(parseAppError(err)).toEqual({ code: "rateLimited", params: ["30", "min"] });
  });

  it("returns null for foreign errors, plain strings and a missing code", () => {
    expect(parseAppError(new Error("boom"))).toBeNull();
    expect(parseAppError("appError:plainString")).toEqual({ code: "plainString", params: [] });
    expect(parseAppError("not a coded error")).toBeNull();
    expect(parseAppError(new Error(APP_ERROR_PREFIX))).toEqual({ code: "", params: [] });
    expect(parseAppError(new Error(`${APP_ERROR_PREFIX}:x`))).toBeNull();
  });
});

describe("normalizeAppSettings", () => {
  it("falls back to the defaults for missing or non-object input", () => {
    expect(normalizeAppSettings(undefined)).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings([])).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings("nope")).toEqual(DEFAULT_APP_SETTINGS);
    expect(normalizeAppSettings({ hosting: [] })).toEqual(DEFAULT_APP_SETTINGS);
  });

  it("clamps numbers, floors fractions and coerces numeric strings", () => {
    const settings = normalizeAppSettings({
      hosting: {
        telegramMemoryMb: 1,
        discordMemoryMb: 99_999,
        cpuPercent: "42.9",
        resourcePollMs: 10,
        stableMs: 5_000.9,
        maxRestartAttempts: 999,
        healthCheckMs: 1_000,
        healthFailureThreshold: 0,
        logKeepRows: 1,
        logRotateBytes: 0,
        logRotateFiles: 99,
      },
    });
    expect(settings.hosting).toEqual({
      telegramMemoryMb: 32,
      discordMemoryMb: 4096,
      cpuPercent: 42,
      resourcePollMs: 1_000,
      stableMs: 5_000,
      maxRestartAttempts: 20,
      healthCheckMs: 5_000,
      healthFailureThreshold: 1,
      logKeepRows: 100,
      logRotateBytes: 64 * 1024,
      logRotateFiles: 20,
      webhookEnabled: DEFAULT_APP_SETTINGS.hosting.webhookEnabled,
    });
  });

  it("keeps the fallback for non-finite values", () => {
    const settings = normalizeAppSettings({
      hosting: { cpuPercent: Number.NaN, telegramMemoryMb: Infinity, stableMs: "abc" },
    });
    expect(settings.hosting.cpuPercent).toBe(DEFAULT_APP_SETTINGS.hosting.cpuPercent);
    expect(settings.hosting.telegramMemoryMb).toBe(DEFAULT_APP_SETTINGS.hosting.telegramMemoryMb);
    expect(settings.hosting.stableMs).toBe(DEFAULT_APP_SETTINGS.hosting.stableMs);
  });

  it("reads booleans from booleans and from '1'/'true'/'0'/'false'", () => {
    expect(
      normalizeAppSettings({ hosting: { webhookEnabled: false } }).hosting.webhookEnabled,
    ).toBe(false);
    expect(normalizeAppSettings({ hosting: { webhookEnabled: true } }).hosting.webhookEnabled).toBe(
      true,
    );
    expect(normalizeAppSettings({ hosting: { webhookEnabled: "1" } }).hosting.webhookEnabled).toBe(
      true,
    );
    expect(
      normalizeAppSettings({ hosting: { webhookEnabled: "true" } }).hosting.webhookEnabled,
    ).toBe(true);
    expect(normalizeAppSettings({ hosting: { webhookEnabled: "0" } }).hosting.webhookEnabled).toBe(
      false,
    );
    expect(
      normalizeAppSettings({ hosting: { webhookEnabled: "false" } }).hosting.webhookEnabled,
    ).toBe(false);
    expect(
      normalizeAppSettings({ hosting: { webhookEnabled: "yes" } }).hosting.webhookEnabled,
    ).toBe(DEFAULT_APP_SETTINGS.hosting.webhookEnabled);
  });

  it("trims and caps the python path", () => {
    expect(normalizeAppSettings({ pythonPath: "  /usr/bin/python3  " }).pythonPath).toBe(
      "/usr/bin/python3",
    );
    expect(normalizeAppSettings({ pythonPath: 42 }).pythonPath).toBe("");
    expect(normalizeAppSettings({ pythonPath: "x".repeat(600) }).pythonPath).toHaveLength(512);
  });
});

describe("rate limits without a cooldown", () => {
  it("blocks until the whole window elapses", () => {
    const now = 1_700_000_000_000;
    const state = { attempts: PASSWORD_CHANGE_LIMIT.max, windowStart: now };
    const decision = nextRateDecision(state, now + 1_000, PASSWORD_CHANGE_LIMIT);
    expect(decision.blocked).toBe(true);
    expect(decision.state).toEqual(state);
    expect(decision.retryAfterMs).toBe(PASSWORD_CHANGE_LIMIT.windowMs - 1_000);
  });

  it("reports a zero retry when the window has just ended while still at the cap", () => {
    const now = 1_700_000_000_000;
    const decision = nextRateDecision(
      { attempts: PASSWORD_CHANGE_LIMIT.max, windowStart: now },
      now + PASSWORD_CHANGE_LIMIT.windowMs,
      PASSWORD_CHANGE_LIMIT,
    );
    expect(decision.blocked).toBe(false);
    expect(decision.state).toEqual({
      attempts: 1,
      windowStart: now + PASSWORD_CHANGE_LIMIT.windowMs,
    });
  });

  it("does not move the window start when a cooldown rule has not reached the cap", () => {
    const now = 1_700_000_000_000;
    const decision = nextRateDecision(
      { attempts: 1, windowStart: now - 1_000 },
      now,
      LOGIN_EMAIL_LIMIT,
    );
    expect(decision.state).toEqual({ attempts: 2, windowStart: now - 1_000 });
  });
});
