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
  listBotAudit: vi.fn(),
  recordSimulationRun: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { listBotAudit, logSimulationRun } from "@/lib/audit-api";

const user = { id: "u1", email: "u@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.listBotAudit).mockReturnValue([]);
});

describe("listBotAudit server fn", () => {
  it("validates the bot id", async () => {
    expect(await errorCodeOf(listBotAudit, null)).toBe("invalidBotId");
    expect(await errorCodeOf(listBotAudit, { botId: 42 })).toBe("invalidBotId");
  });

  it("normalizes the limit into 1..500 and defaults to 200", async () => {
    await callServerFn(listBotAudit, { botId: "b1" });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 200);

    await callServerFn(listBotAudit, { botId: "b1", limit: 0 });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 1);

    await callServerFn(listBotAudit, { botId: "b1", limit: 10_000 });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 500);

    await callServerFn(listBotAudit, { botId: "b1", limit: 12.7 });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 12);

    await callServerFn(listBotAudit, { botId: "b1", limit: Number.NaN });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 200);

    await callServerFn(listBotAudit, { botId: "b1", limit: "many" });
    expect(db.listBotAudit).toHaveBeenLastCalledWith("b1", 200);
  });

  it("requires a session and bot access", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listBotAudit, { botId: "b1" })).toBe("unauthorized");

    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.requireBotAccess).mockImplementationOnce(() => {
      throw new Error("appError:forbidden:no access");
    });
    expect(await errorCodeOf(listBotAudit, { botId: "b1" })).toBe("forbidden");
    expect(db.requireBotAccess).toHaveBeenCalledWith("u1", "b1");
  });

  it("returns the audit rows", async () => {
    const rows = [{ id: "a1", bot_id: "b1" }];
    vi.mocked(db.listBotAudit).mockReturnValue(rows as never);
    const result = await callServerFn<typeof rows>(listBotAudit, { botId: "b1", limit: 5 });
    expect(result).toBe(rows);
  });
});

describe("logSimulationRun server fn", () => {
  it("validates the bot id and trims the command", async () => {
    expect(await errorCodeOf(logSimulationRun, null)).toBe("invalidBotId");
    expect(await errorCodeOf(logSimulationRun, { botId: "" })).toBe("invalidBotId");
    await expect(
      callServerFn(logSimulationRun, { botId: "b1", command: `  ${"x".repeat(200)}  ` }),
    ).resolves.toEqual({ ok: true });
    expect(db.recordSimulationRun).toHaveBeenCalledWith("u1", "b1", "x".repeat(120));
    await callServerFn(logSimulationRun, { botId: "b1", command: 42 });
    expect(db.recordSimulationRun).toHaveBeenLastCalledWith("u1", "b1", "");
  });

  it("requires a session", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(logSimulationRun, { botId: "b1", command: "/start" })).toBe(
      "unauthorized",
    );
  });
});
