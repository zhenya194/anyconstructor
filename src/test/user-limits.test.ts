import { afterEach, describe, expect, it, vi } from "vitest";

import { parseAppError } from "@/lib/errors";
import {
  assertHostedBotQuota,
  DEFAULT_BOT_QUOTA,
  DEFAULT_HOSTED_BOT_QUOTA,
  MAX_BOT_QUOTA,
  MAX_HOSTED_BOT_QUOTA,
} from "@/lib/user-admin";
import {
  defaultBotQuota,
  MAX_BOTS_ENV,
  MAX_HOSTED_BOTS_ENV,
  maxHostedBotsPerUser,
} from "@/lib/user-limits.server";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("defaultBotQuota", () => {
  it("uses the built-in allowance when the env var is missing or empty", () => {
    expect(defaultBotQuota()).toBe(DEFAULT_BOT_QUOTA);
    vi.stubEnv(MAX_BOTS_ENV, "");
    expect(defaultBotQuota()).toBe(DEFAULT_BOT_QUOTA);
  });

  it("reads MAX_BOTS_PER_USER from the environment", () => {
    vi.stubEnv(MAX_BOTS_ENV, "20");
    expect(defaultBotQuota()).toBe(20);
    vi.stubEnv(MAX_BOTS_ENV, "0");
    expect(defaultBotQuota()).toBe(0);
  });

  it("falls back on junk and clamps to the hard ceiling", () => {
    vi.stubEnv(MAX_BOTS_ENV, "many");
    expect(defaultBotQuota()).toBe(DEFAULT_BOT_QUOTA);
    vi.stubEnv(MAX_BOTS_ENV, "-3");
    expect(defaultBotQuota()).toBe(DEFAULT_BOT_QUOTA);
    vi.stubEnv(MAX_BOTS_ENV, String(MAX_BOT_QUOTA + 500));
    expect(defaultBotQuota()).toBe(MAX_BOT_QUOTA);
    vi.stubEnv(MAX_BOTS_ENV, "7.9");
    expect(defaultBotQuota()).toBe(7);
  });
});

describe("maxHostedBotsPerUser", () => {
  it("defaults to one hosted bot per account", () => {
    expect(maxHostedBotsPerUser()).toBe(DEFAULT_HOSTED_BOT_QUOTA);
  });

  it("reads MAX_HOSTED_BOTS_PER_USER and treats zero as unlimited", () => {
    vi.stubEnv(MAX_HOSTED_BOTS_ENV, "3");
    expect(maxHostedBotsPerUser()).toBe(3);
    vi.stubEnv(MAX_HOSTED_BOTS_ENV, "0");
    expect(maxHostedBotsPerUser()).toBe(0);
  });

  it("falls back on junk and clamps to the ceiling", () => {
    vi.stubEnv(MAX_HOSTED_BOTS_ENV, "lots");
    expect(maxHostedBotsPerUser()).toBe(DEFAULT_HOSTED_BOT_QUOTA);
    vi.stubEnv(MAX_HOSTED_BOTS_ENV, String(MAX_HOSTED_BOT_QUOTA + 50));
    expect(maxHostedBotsPerUser()).toBe(MAX_HOSTED_BOT_QUOTA);
  });
});

describe("assertHostedBotQuota", () => {
  it("allows starts below the limit", () => {
    expect(() => assertHostedBotQuota(0, 1)).not.toThrow();
  });

  it("rejects starts at or above the limit with the limit in the error", () => {
    let error: unknown;
    try {
      assertHostedBotQuota(1, 1);
    } catch (err) {
      error = err;
    }
    expect(parseAppError(error)).toEqual({ code: "hostingLimitExceeded", params: ["1"] });
    expect(() => assertHostedBotQuota(5, 5)).toThrow(/appError:hostingLimitExceeded:5/);
  });

  it("treats a zero limit as unlimited", () => {
    expect(() => assertHostedBotQuota(999, 0)).not.toThrow();
  });
});
