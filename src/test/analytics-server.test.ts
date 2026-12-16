import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  requireBotAccess: vi.fn(),
  getBotAnalyticsSummary: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { getBotAnalytics } from "@/lib/analytics";
import type { BotAnalyticsSummary } from "@/lib/analytics-events";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  is_admin: false,
};

const emptySummary: BotAnalyticsSummary = {
  totalEvents: 0,
  totalMessages: 0,
  totalUsers: 0,
  totalCommands: 0,
  totalCallbacks: 0,
  topCommands: [],
  daily: [],
  firstEventAt: null,
  lastEventAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.requireBotAccess).mockReturnValue({ bot: { id: "b1" } } as never);
  vi.mocked(db.getBotAnalyticsSummary).mockReturnValue(emptySummary);
});

describe("getBotAnalytics", () => {
  it("returns the summary after checking access to the bot", async () => {
    const summary = {
      ...emptySummary,
      totalEvents: 3,
      totalMessages: 2,
      totalUsers: 1,
    };
    vi.mocked(db.getBotAnalyticsSummary).mockReturnValue(summary);

    await expect(callServerFn(getBotAnalytics, { botId: "b1", days: 30 })).resolves.toEqual(
      summary,
    );
    expect(db.requireBotAccess).toHaveBeenCalledWith("u1", "b1");
    expect(db.getBotAnalyticsSummary).toHaveBeenCalledWith("b1", 30);
  });

  it("defaults the period to 7 days and rejects unsupported periods", async () => {
    await callServerFn(getBotAnalytics, { botId: "b1" });
    expect(db.getBotAnalyticsSummary).toHaveBeenCalledWith("b1", 7);

    expect(await errorCodeOf(getBotAnalytics, { botId: "b1", days: 14 })).toBe("invalidPeriod");
    expect(await errorCodeOf(getBotAnalytics, { botId: "b1", days: 0 })).toBe("invalidPeriod");
    expect(await errorCodeOf(getBotAnalytics, { botId: "b1", days: "7" })).toBe("invalidPeriod");
  });

  it("rejects a missing, non-string or empty bot id", async () => {
    expect(await errorCodeOf(getBotAnalytics, null)).toBe("invalidBotId");
    expect(await errorCodeOf(getBotAnalytics, {})).toBe("invalidBotId");
    expect(await errorCodeOf(getBotAnalytics, { botId: 42 })).toBe("invalidBotId");
    expect(await errorCodeOf(getBotAnalytics, { botId: "" })).toBe("invalidBotId");
    expect(db.getBotAnalyticsSummary).not.toHaveBeenCalled();
  });

  it("requires a signed-in session", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(getBotAnalytics, { botId: "b1" })).toBe("unauthorized");
    expect(db.getBotAnalyticsSummary).not.toHaveBeenCalled();
  });

  it("propagates an access denial", async () => {
    vi.mocked(db.requireBotAccess).mockImplementation(() => {
      throw new Error("appError:forbidden");
    });
    expect(await errorCodeOf(getBotAnalytics, { botId: "b1" })).toBe("forbidden");
    expect(db.getBotAnalyticsSummary).not.toHaveBeenCalled();
  });
});
