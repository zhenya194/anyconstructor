import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Safety net: if anything bypasses the db mock, never touch the real data/app.db.
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(tmpdir(), "ac-hosting-test.db");

const hoisted = vi.hoisted(() => ({
  db: {
    saveBotHosting: vi.fn(),
    appendBotHostingLogs: vi.fn(),
    pruneBotHostingLogs: vi.fn(),
    recordBotAnalyticsEvent: vi.fn(),
    addBotHostingAlert: vi.fn(),
    createMail: vi.fn(),
    getUserById: vi.fn(() => ({ id: "u1", email: "a@b.test" })),
    getUserLocale: vi.fn(() => "en"),
    getUserBotDownEmail: vi.fn(() => true),
    getBotHosting: vi.fn(),
    readBotHostingLogTail: vi.fn(() => ""),
    deleteBotHostingLogs: vi.fn(),
    deleteBotHosting: vi.fn(),
    listBotHostings: vi.fn(() => []),
    getBot: vi.fn(),
    getBotVersion: vi.fn(),
    getBotSecretValues: vi.fn(() => ({})),
  },
  spawn: vi.fn(),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  existsSync: vi.fn(() => true),
  readFileSync: vi.fn(() => ""),
  renameSync: vi.fn(),
  rmSync: vi.fn(),
  createWriteStream: vi.fn(),
  readFile: vi.fn(async () => ""),
  createServer: vi.fn(),
  writeFileSecure: vi.fn(),
  generateBotFiles: vi.fn(() => ({ "bot.py": "# bot" })),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  settings: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  default: { spawn: hoisted.spawn },
  spawn: hoisted.spawn,
}));
const fsMock = {
  createWriteStream: hoisted.createWriteStream,
  existsSync: hoisted.existsSync,
  mkdirSync: hoisted.mkdirSync,
  readFileSync: hoisted.readFileSync,
  renameSync: hoisted.renameSync,
  rmSync: hoisted.rmSync,
  writeFileSync: hoisted.writeFileSync,
};
vi.mock("node:fs", () => ({ default: fsMock, ...fsMock }));
vi.mock("node:fs/promises", () => ({
  default: { readFile: hoisted.readFile },
  readFile: hoisted.readFile,
}));
vi.mock("node:net", () => ({
  default: { createServer: hoisted.createServer },
  createServer: hoisted.createServer,
}));
vi.mock("@/lib/db.server", () => hoisted.db);
hoisted.settings.mockImplementation(() => ({
  pythonPath: "",
  hosting: {
    discordMemoryMb: 384,
    telegramMemoryMb: 192,
    cpuPercent: 80,
    logKeepRows: 5000,
    logRotateFiles: 3,
    logRotateBytes: 10_000_000,
    resourcePollMs: 60_000,
    healthCheckMs: 60_000,
    healthFailureThreshold: 3,
    maxRestartAttempts: 5,
    stableMs: 60_000,
    webhookEnabled: true,
  },
}));

vi.mock("@/lib/app-settings.server", () => ({
  getAppSettings: hoisted.settings,
}));

vi.mock("@/lib/codegen", () => ({ generateBotFiles: hoisted.generateBotFiles }));
vi.mock("@/lib/codegen/shared", () => ({
  envValue: (value: string) => value,
  secretEnvLines: () => [],
}));
vi.mock("@/lib/media.server", () => ({ mediaAssetsForFlow: async () => ({ files: {} }) }));
vi.mock("@/lib/secure-fs.server", () => ({ writeFileSecure: hoisted.writeFileSecure }));
vi.mock("@/lib/logger", () => ({ createLogger: () => hoisted.log }));
vi.mock("@/lib/email.server", () => ({ sendEmail: vi.fn(async () => true) }));

class FakeStream {
  bytesWritten = 0;
  chunks: string[] = [];
  write(chunk: string) {
    this.chunks.push(chunk);
    return true;
  }
  end(cb?: () => void) {
    cb?.();
  }
}

class FakeChild extends EventEmitter {
  pid: number;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  constructor(pid = 4242) {
    super();
    this.pid = pid;
  }
  kill() {
    return true;
  }
}

const children: FakeChild[] = [];
let stream: FakeStream;

function fakeSpawn(command: string): FakeChild {
  if (command === "taskkill" || command === "tasklist") {
    const killer = new FakeChild(1);
    setTimeout(() => killer.emit("exit", 0), 0);
    return killer;
  }
  const child = new FakeChild();
  children.push(child);
  return child;
}

const hosting = await import("@/lib/hosting.server");

const FLOW = { commands: [], init: [], layout: {}, standaloneBlocks: [] } as never;

function opts(botId: string, extra: Record<string, unknown> = {}) {
  return {
    botId,
    userId: "u1",
    botName: "Helper",
    platform: "telegram" as const,
    flow: FLOW,
    tokenName: "BOT_TOKEN",
    token: "123456789:abcdefghij",
    secretValues: {},
    ...extra,
  };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
  children.length = 0;
  stream = new FakeStream();
  hoisted.createWriteStream.mockReturnValue(stream);
  hoisted.spawn.mockImplementation((command: string) => fakeSpawn(command));
  hoisted.existsSync.mockReturnValue(true);
  hoisted.createServer.mockImplementation(() => ({
    once: vi.fn(),
    listen: (_port: number, _host: string, cb: () => void) => cb(),
    address: () => ({ port: 5555 }),
    close: (cb: () => void) => cb(),
  }));
  process.env["APP_BASE_URL"] = "https://app.test";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 200 })),
  );
});

describe("hosting manager lifecycle", () => {
  it("writes the project, spawns Python and persists the running state", async () => {
    await hosting.startHosting(opts("life"));
    await settle();
    expect(hoisted.generateBotFiles).toHaveBeenCalled();
    expect(hoisted.spawn).toHaveBeenCalledWith(
      expect.any(String),
      [expect.stringContaining("bot.py")],
      expect.objectContaining({ windowsHide: true }),
    );
    const child = children[0]!;
    child.emit("spawn");
    await settle();

    const state = await hosting.readHostingState("life");
    expect(state.status).toBe("running");
    expect(state.pid).toBe(4242);
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "life", status: "running" }),
    );

    child.stdout!.emit("data", Buffer.from('__AC_ANALYTICS__ {"kind":"message"}\nhello\n'));
    await hosting.readHostingLog("life");
    expect(hoisted.db.appendBotHostingLogs).toHaveBeenCalledWith(
      "life",
      expect.any(String),
      expect.arrayContaining(["hello"]),
    );
    expect(hoisted.db.recordBotAnalyticsEvent).toHaveBeenCalled();
  });

  it("schedules a restart after an unexpected exit and stops on request", async () => {
    await hosting.startHosting(opts("crash"));
    await settle();
    const child = children[0]!;
    child.emit("spawn");
    await settle();
    child.stdout!.emit("data", Buffer.from("Traceback\nboom\n"));
    child.emit("exit", 1, null);
    await settle();

    const crashed = await hosting.readHostingState("crash");
    expect(crashed.status).toBe("starting");
    expect(crashed.lastError).toContain("boom");
    expect(crashed.restarts).toBe(1);

    await hosting.stopHosting("crash");
    const stopped = await hosting.readHostingState("crash");
    expect(stopped.status).toBe("stopped");
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "crash", status: "stopped", desired_running: 0 }),
    );
  });

  it("reports a clean exit as stopped and removes the bot directory", async () => {
    await hosting.startHosting(opts("clean"));
    await settle();
    const child = children[0]!;
    child.emit("spawn");
    child.emit("exit", 0, null);
    await settle();
    expect((await hosting.readHostingState("clean")).status).toBe("stopped");

    await hosting.removeHosting("missing");
    expect(hoisted.db.deleteBotHosting).toHaveBeenCalledWith("missing");
  });

  it("gives up after the restart cap", async () => {
    await hosting.startHosting(opts("loop", { restartAttempts: 5 }));
    await settle();
    const child = children[0]!;
    child.emit("spawn");
    child.emit("exit", 1, null);
    await settle();
    const state = await hosting.readHostingState("loop");
    expect(state.status).toBe("error");
    expect(state.lastError).toContain("gave up");
    expect(state.status).toBe("error");
  });
});

describe("hosting manager webhook", () => {
  it("rejects unknown bots, wrong secrets and stopped bots", async () => {
    const missing = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: "{}" }),
      "nope",
      "secret",
    );
    expect(missing.status).toBe(404);

    await hosting.startHosting(opts("hook", { mode: "webhook" }));
    await settle();
    const child = children[0]!;
    child.emit("spawn");
    await settle();

    const wrong = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: "{}" }),
      "hook",
      "wrong",
    );
    expect(wrong.status).toBe(404);

    const stored = hoisted.db.saveBotHosting.mock.calls
      .map(([row]) => row as { webhook_secret?: string })
      .find((row) => row.webhook_secret);
    const secret = stored!.webhook_secret!;
    const ok = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: "{}" }),
      "hook",
      secret,
    );
    expect(ok.status).toBe(200);

    await hosting.stopHosting("hook");
    const stopped = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: "{}" }),
      "hook",
      secret,
    );
    expect(stopped.status).toBe(503);
  });

  it("rejects a same-length secret that differs in the last character", async () => {
    await hosting.startHosting(opts("hook-last", { mode: "webhook", webhookSecret: "abcd1234" }));
    await settle();
    children[0]!.emit("spawn");
    await settle();
    const bad = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: "{}" }),
      "hook-last",
      "abcd1235",
    );
    expect(bad.status).toBe(404);
  });

  it("refuses an oversized webhook body", async () => {
    await hosting.startHosting(opts("big", { mode: "webhook" }));
    await settle();
    children[0]!.emit("spawn");
    await settle();
    const stored = hoisted.db.saveBotHosting.mock.calls
      .map(([row]) => row as { webhook_secret?: string })
      .find((row) => row.webhook_secret);
    const secret = stored!.webhook_secret!;
    const res = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", {
        method: "POST",
        headers: { "content-length": String(2_000_000) },
        body: "{}",
      }),
      "big",
      secret,
    );
    expect(res.status).toBe(413);
  });
});

describe("hosting manager reconcile", () => {
  it("clears stale rows and fails resumable bots without a token", async () => {
    hoisted.db.listBotHostings.mockReturnValue([
      { bot_id: "idle", user_id: "u1", desired_running: 0, status: "running", pid: null },
      {
        bot_id: "resume",
        user_id: "u1",
        desired_running: 1,
        status: "stopped",
        pid: null,
        restart_attempts: 0,
        mode: "polling",
        version_id: null,
      },
    ] as never);
    hoisted.db.getBot.mockReturnValue({
      id: "resume",
      user_id: "u1",
      name: "R",
      platform: "telegram",
      flow: JSON.stringify(FLOW),
    });
    await hosting.reconcileHosting();
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "idle", status: "stopped" }),
    );
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "resume", status: "error", desired_running: 0 }),
    );
  });

  it("reads a persisted state when no process is live", async () => {
    hoisted.db.getBotHosting.mockReturnValue({
      bot_id: "ghost",
      status: "running",
      pid: 999,
      started_at: "2026-01-01T00:00:00.000Z",
      stopped_at: null,
      last_error: null,
      version_id: null,
      mode: "polling",
      restarts: 2,
      health_ok: 1,
      health_checked_at: "2026-01-01T00:00:00.000Z",
      health_error: null,
      desired_running: 1,
      restart_attempts: 0,
    });
    const state = await hosting.readHostingState("ghost");
    expect(state.status).toBe("stopped");
    expect(state.restarts).toBe(2);
    expect(state.health.ok).toBe(true);
  });
});
