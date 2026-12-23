import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  requireBotCapability: vi.fn(),
  listBotHostingAlerts: vi.fn(() => []),
  listBotHostingSamples: vi.fn(() => []),
  getBotVersionName: vi.fn(() => null),
  listBotSecrets: vi.fn(() => []),
  upsertBotSecret: vi.fn(),
  getBotSecretValues: vi.fn(() => ({})),
  enforceRateLimit: vi.fn(),
  getBotVersion: vi.fn(),
  updateBotFlow: vi.fn(),
  countUserHostedBots: vi.fn(() => 0),
}));

vi.mock("@/lib/hosting.server", () => ({
  readHostingState: vi.fn(),
  readHostingLog: vi.fn(async () => "log tail"),
  startHosting: vi.fn(async () => undefined),
  stopHosting: vi.fn(async () => undefined),
}));

import * as db from "@/lib/db.server";
import * as manager from "@/lib/hosting.server";
import {
  getBotHosting,
  getBotHostingHistory,
  startBotHosting,
  stopBotHosting,
} from "@/lib/hosting";
import { parseFlow } from "@/lib/flow";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  is_admin: false,
};

const bot = {
  id: "b1",
  user_id: "u1",
  name: "Bot",
  platform: "telegram",
  username: null,
  flow: parseFlow({ commands: [] }),
  is_active: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const runtime = {
  status: "stopped",
  pid: null,
  startedAt: null,
  stoppedAt: null,
  lastError: null,
  versionId: null,
  mode: "polling",
  restarts: 0,
  health: { ok: null, checkedAt: null, error: null, failures: 0 },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.requireBotAccess).mockReturnValue({
    bot,
    role: "owner",
    permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
  } as never);
  vi.mocked(db.requireBotCapability).mockReturnValue({ bot, role: "owner" } as never);
  vi.mocked(db.listBotHostingAlerts).mockReturnValue([] as never);
  vi.mocked(db.listBotHostingSamples).mockReturnValue([] as never);
  vi.mocked(db.listBotSecrets).mockReturnValue([] as never);
  vi.mocked(db.getBotSecretValues).mockReturnValue({} as never);
  vi.mocked(manager.readHostingState).mockResolvedValue(runtime as never);
  vi.mocked(manager.readHostingLog).mockResolvedValue("log tail" as never);
  vi.mocked(db.countUserHostedBots).mockReturnValue(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getBotHosting", () => {
  it("returns the runtime state with a version name and alerts", async () => {
    vi.mocked(manager.readHostingState).mockResolvedValue({ ...runtime, versionId: "v1" } as never);
    vi.mocked(db.getBotVersionName).mockReturnValue("Snapshot" as never);
    vi.mocked(db.listBotHostingAlerts).mockReturnValue([
      {
        id: "al1",
        kind: "down",
        severity: "error",
        message: "crashed",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ] as never);

    const state = await callServerFn<Record<string, unknown>>(getBotHosting, { botId: "b1" });
    expect(state["versionName"]).toBe("Snapshot");
    expect(state["tokenName"]).toBe("BOT_TOKEN");
    expect(state["alerts"]).toEqual([
      {
        id: "al1",
        kind: "down",
        severity: "error",
        message: "crashed",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(state["logTail"]).toBe("log tail");
  });

  it("hides the log and log-derived fields from users who may not host", async () => {
    vi.mocked(db.requireBotAccess).mockReturnValue({
      bot,
      role: "editor",
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
    } as never);
    vi.mocked(manager.readHostingState).mockResolvedValue({
      ...runtime,
      lastError: "crashed: token 123456789:abcdefghijk rejected",
      health: { ok: false, checkedAt: null, error: "probe failed", failures: 1 },
    } as never);
    vi.mocked(db.listBotHostingAlerts).mockReturnValue([
      {
        id: "al1",
        kind: "down",
        severity: "error",
        message: "crashed: token 123456789:abcdefghijk rejected",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ] as never);
    const state = await callServerFn<Record<string, unknown>>(getBotHosting, { botId: "b1" });
    expect(state["logTail"]).toBe("");
    expect(state["lastError"]).toBeNull();
    expect(state["alerts"]).toEqual([]);
    expect(state["health"]).toMatchObject({ error: null });
  });

  it("reports whether a token secret is stored", async () => {
    vi.mocked(db.listBotSecrets).mockReturnValue([{ name: "TELEGRAM_TOKEN" }] as never);
    const state = await callServerFn<Record<string, unknown>>(getBotHosting, { botId: "b1" });
    expect(state["tokenConfigured"]).toBe(true);
  });

  it("rejects a bad bot id and a signed-out session", async () => {
    expect(await errorCodeOf(getBotHosting, { botId: "" })).toBe("invalidBotId");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(getBotHosting, { botId: "b1" })).toBe("unauthorized");
  });
});

describe("getBotHostingHistory", () => {
  it("maps stored snapshots into the client shape", async () => {
    vi.mocked(db.listBotHostingSamples).mockReturnValue([
      { bot_id: "b1", status: "running", health_ok: 1, created_at: "2026-01-01T00:00:00.000Z" },
      { bot_id: "b1", status: "stopped", health_ok: null, created_at: "2026-01-01T01:00:00.000Z" },
      { bot_id: "b1", status: "running", health_ok: 0, created_at: "2026-01-01T02:00:00.000Z" },
    ] as never);

    const result = await callServerFn<{ samples: unknown[] }>(getBotHostingHistory, {
      botId: "b1",
    });
    expect(result.samples).toEqual([
      { status: "running", healthOk: true, createdAt: "2026-01-01T00:00:00.000Z" },
      { status: "stopped", healthOk: null, createdAt: "2026-01-01T01:00:00.000Z" },
      { status: "running", healthOk: false, createdAt: "2026-01-01T02:00:00.000Z" },
    ]);
    expect(db.listBotHostingSamples).toHaveBeenCalledWith("b1", expect.any(String));
  });

  it("rejects a bad bot id and a signed-out session", async () => {
    expect(await errorCodeOf(getBotHostingHistory, { botId: "" })).toBe("invalidBotId");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(getBotHostingHistory, { botId: "b1" })).toBe("unauthorized");
  });
});

describe("startBotHosting", () => {
  it("starts with a token entered in the dialog and stores it", async () => {
    await callServerFn(startBotHosting, {
      botId: "b1",
      flow: { commands: [] },
      token: "123456789:abcdefghijk",
      mode: "webhook",
    });
    expect(db.upsertBotSecret).toHaveBeenCalledWith("b1", "BOT_TOKEN", "123456789:abcdefghijk");
    expect(db.updateBotFlow).toHaveBeenCalledWith("u1", "b1", expect.anything());
    expect(manager.startHosting).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "b1",
        versionId: null,
        mode: "webhook",
        platform: "telegram",
      }),
    );
  });

  it("refuses to store a new token secret past the per-bot cap", async () => {
    vi.mocked(db.listBotSecrets).mockReturnValue(
      Array.from({ length: 50 }, (_, i) => ({ name: `S${i}` })) as never,
    );
    expect(
      await errorCodeOf(startBotHosting, {
        botId: "b1",
        flow: { commands: [] },
        token: "123456789:abcdefghijk",
      }),
    ).toBe("tooManySecrets");
    expect(db.upsertBotSecret).not.toHaveBeenCalled();
    expect(manager.startHosting).not.toHaveBeenCalled();
  });

  it("updates an existing token secret even when the cap is reached", async () => {
    vi.mocked(db.listBotSecrets).mockReturnValue([
      { name: "BOT_TOKEN" },
      ...Array.from({ length: 49 }, (_, i) => ({ name: `S${i}` })),
    ] as never);
    await callServerFn(startBotHosting, {
      botId: "b1",
      flow: { commands: [] },
      token: "123456789:abcdefghijk",
    });
    expect(db.upsertBotSecret).toHaveBeenCalledWith("b1", "BOT_TOKEN", "123456789:abcdefghijk");
  });

  it("reuses a stored token from the candidate secrets", async () => {
    vi.mocked(db.getBotSecretValues).mockReturnValue({
      TELEGRAM_TOKEN: "  987654321:zyxwvutsrq  ",
    } as never);
    await callServerFn(startBotHosting, { botId: "b1", flow: { commands: [] } });
    expect(manager.startHosting).toHaveBeenCalledWith(
      expect.objectContaining({ token: "987654321:zyxwvutsrq", mode: "polling" }),
    );
  });

  it("enforces the hosted-bot limit from the environment", async () => {
    vi.stubEnv("MAX_HOSTED_BOTS_PER_USER", "1");
    vi.mocked(db.countUserHostedBots).mockReturnValue(1);
    expect(
      await errorCodeOf(startBotHosting, {
        botId: "b1",
        flow: { commands: [] },
        token: "123456789:abcdefghijk",
      }),
    ).toBe("hostingLimitExceeded");
    expect(db.countUserHostedBots).toHaveBeenCalledWith("u1", "b1");
    expect(manager.startHosting).not.toHaveBeenCalled();
  });

  it("lets an account restart its own running bot", async () => {
    vi.stubEnv("MAX_HOSTED_BOTS_PER_USER", "1");
    vi.mocked(db.countUserHostedBots).mockReturnValue(0);
    await callServerFn(startBotHosting, {
      botId: "b1",
      flow: { commands: [] },
      token: "123456789:abcdefghijk",
    });
    expect(manager.startHosting).toHaveBeenCalled();
  });

  it("requires a token", async () => {
    expect(await errorCodeOf(startBotHosting, { botId: "b1", flow: { commands: [] } })).toBe(
      "hostingTokenRequired",
    );
  });

  it("starts a saved version and ignores the submitted flow", async () => {
    vi.mocked(db.getBotVersion).mockReturnValue({
      id: "v1",
      flow: { commands: [] },
    } as never);
    await callServerFn(startBotHosting, {
      botId: "b1",
      token: "123456789:abcdefghijk",
      versionId: "v1",
    });
    expect(db.updateBotFlow).not.toHaveBeenCalled();
    expect(manager.startHosting).toHaveBeenCalledWith(expect.objectContaining({ versionId: "v1" }));
  });

  it("starts a saved version without an explicit token, using the stored one", async () => {
    vi.mocked(db.getBotSecretValues).mockReturnValue({ BOT_TOKEN: "stored-token-123" } as never);
    vi.mocked(db.getBotVersion).mockReturnValue({
      id: "v1",
      flow: { commands: [] },
    } as never);
    await callServerFn(startBotHosting, { botId: "b1", versionId: "v1" });
    expect(db.upsertBotSecret).not.toHaveBeenCalled();
    expect(manager.startHosting).toHaveBeenCalledWith(
      expect.objectContaining({ versionId: "v1", token: "stored-token-123" }),
    );
  });

  it("reports a missing saved version", async () => {
    vi.mocked(db.getBotVersion).mockReturnValue(null as never);
    expect(
      await errorCodeOf(startBotHosting, {
        botId: "b1",
        token: "123456789:abcdefghijk",
        versionId: "v1",
      }),
    ).toBe("versionNotFound");
  });

  it("forces polling for Discord and rejects malformed tokens", async () => {
    vi.mocked(db.requireBotCapability).mockReturnValue({
      bot: { ...bot, platform: "discord" },
      role: "owner",
    } as never);
    await callServerFn(startBotHosting, {
      botId: "b1",
      flow: { commands: [] },
      token: "discord-token-123",
      mode: "webhook",
    });
    expect(manager.startHosting).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "discord", mode: "polling" }),
    );

    expect(await errorCodeOf(startBotHosting, { botId: "b1", flow: {}, token: "bad token" })).toBe(
      "invalidHostingToken",
    );
  });

  it("rejects hosting without the capability", async () => {
    vi.mocked(db.requireBotCapability).mockImplementation(() => {
      throw new Error("appError:permissionDenied");
    });
    expect(
      await errorCodeOf(startBotHosting, { botId: "b1", flow: {}, token: "123456789:abcdefghijk" }),
    ).toBe("permissionDenied");
  });
});

describe("stopBotHosting", () => {
  it("stops the process and returns the fresh state", async () => {
    const state = await callServerFn<Record<string, unknown>>(stopBotHosting, { botId: "b1" });
    expect(manager.stopHosting).toHaveBeenCalledWith("b1");
    expect(state["tokenName"]).toBe("BOT_TOKEN");
    expect(state["logTail"]).toBe("log tail");
  });

  it("rejects stopping when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(stopBotHosting, { botId: "b1" })).toBe("unauthorized");
  });

  it("reports a stored token from the candidate secret names", async () => {
    vi.mocked(db.listBotSecrets).mockReturnValue([{ name: "TELEGRAM_BOT_TOKEN" }] as never);
    const state = await callServerFn<Record<string, unknown>>(stopBotHosting, { botId: "b1" });
    expect(state["tokenConfigured"]).toBe(true);
  });
});

describe("startBotHosting: auth guard", () => {
  it("rejects a signed-out caller", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(startBotHosting, { botId: "b1", flow: {} })).toBe("unauthorized");
  });
});
