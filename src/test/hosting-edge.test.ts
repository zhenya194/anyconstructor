import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(tmpdir(), "ac-hosting-edge-test.db");

const hoisted = vi.hoisted(() => ({
  db: {
    saveBotHosting: vi.fn(),
    appendBotHostingLogs: vi.fn(),
    pruneBotHostingLogs: vi.fn(),
    recordBotAnalyticsEvent: vi.fn(),
    addBotHostingAlert: vi.fn(),
    createMail: vi.fn(),
    getUserById: vi.fn<(id: string) => { id: string; email: string }>(() => ({
      id: "u1",
      email: "a@b.test",
    })),
    getUserLocale: vi.fn<(id: string) => string>(() => "en"),
    getUserBotDownEmail: vi.fn<(id: string) => boolean>(() => true),
    getBotHosting: vi.fn(),
    readBotHostingLogTail: vi.fn(() => ""),
    deleteBotHostingLogs: vi.fn(),
    deleteBotHosting: vi.fn(),
    listBotHostings: vi.fn(() => []),
    getBot: vi.fn(),
    getBotVersion: vi.fn(),
    getBotSecretValues: vi.fn<(...args: [string, string[]]) => Record<string, string>>(
      (..._args: [string, string[]]) => ({}),
    ),
  },
  spawn: vi.fn(),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  existsSync: vi.fn<(file: string) => boolean>(() => true),
  readFileSync: vi.fn<(file: string, encoding?: string) => string>(() => ""),
  renameSync: vi.fn(),
  rmSync: vi.fn(),
  createWriteStream: vi.fn(),
  readFile: vi.fn<(file: string, encoding?: string) => Promise<string>>(async () => ""),
  createServer: vi.fn(),
  writeFileSecure: vi.fn(),
  generateBotFiles: vi.fn<(...args: [string, ...unknown[]]) => Record<string, string>>(
    (..._args: [string, ...unknown[]]) => ({ "bot.py": "# bot" }),
  ),
  sendEmail: vi.fn(async () => true),
  mediaAssetsForFlow: vi.fn(async () => ({ files: {}, missing: [] })),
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

function defaultSettings() {
  return {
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
  };
}
hoisted.settings.mockImplementation(defaultSettings);

vi.mock("@/lib/app-settings.server", () => ({ getAppSettings: hoisted.settings }));
vi.mock("@/lib/codegen", () => ({ generateBotFiles: hoisted.generateBotFiles }));
vi.mock("@/lib/codegen/shared", () => ({
  envValue: (value: string) => value,
  secretEnvLines: () => [],
}));
vi.mock("@/lib/media.server", () => ({ mediaAssetsForFlow: hoisted.mediaAssetsForFlow }));
vi.mock("@/lib/secure-fs.server", () => ({ writeFileSecure: hoisted.writeFileSecure }));
vi.mock("@/lib/logger", () => ({ createLogger: () => hoisted.log }));
vi.mock("@/lib/email.server", () => ({ sendEmail: hoisted.sendEmail }));

class FakeStream {
  bytesWritten = 0;
  chunks: string[] = [];
  ended = false;
  write(chunk: string) {
    this.chunks.push(chunk);
    return true;
  }
  end(cb?: () => void) {
    this.ended = true;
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

const originalPlatform = process.platform;
let botChildren: FakeChild[] = [];
let streams: FakeStream[] = [];
let tasklistOutput = "";
let psOutput = "";
let commandExitCode = 0;
let emitCommandError = false;
let holdCommands = false;
let heldCommands: FakeChild[] = [];
let spawnedCommands: Array<{ command: string; args: string[] }> = [];
let tracked: string[] = [];
let platformSpy: ReturnType<typeof vi.spyOn> | null = null;
let killSpy: ReturnType<typeof vi.spyOn> | null = null;

function setPlatform(platform: NodeJS.Platform) {
  Object.defineProperty(process, "platform", { value: platform, configurable: true });
}

const nextMicrotask = (fn: () => void) =>
  Promise.resolve().then(() => {
    fn();
  });

function fakeSpawn(command: string, args: string[] = []): FakeChild {
  spawnedCommands.push({ command, args });
  const child = new FakeChild(9000);
  if (command === "taskkill") {
    void nextMicrotask(() => child.emit("exit", 0));
    return child;
  }
  if (command === "tasklist") {
    void nextMicrotask(() => {
      if (tasklistOutput) child.stdout.emit("data", Buffer.from(tasklistOutput));
      child.emit("exit", 0);
    });
    return child;
  }
  if (command === "ps") {
    void nextMicrotask(() => {
      if (psOutput) child.stdout.emit("data", Buffer.from(psOutput));
      child.emit("exit", 0);
    });
    return child;
  }
  if (args.some((arg) => arg.endsWith("bot.py"))) {
    botChildren.push(child);
    return child;
  }
  if (holdCommands) {
    heldCommands.push(child);
    return child;
  }
  void nextMicrotask(() => {
    if (emitCommandError) {
      child.emit("error", new Error("command failed"));
      return;
    }
    if (commandExitCode !== 0) {
      child.stderr.emit("data", Buffer.from("install failed"));
      child.emit("exit", commandExitCode);
    } else {
      child.stdout.emit("data", Buffer.from("ok"));
      child.emit("exit", 0);
    }
  });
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
function track(botId: string) {
  tracked.push(botId);
  return botId;
}

async function settle() {
  if (!vi.isFakeTimers()) {
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useRealTimers();
  hoisted.settings.mockImplementation(defaultSettings);
  botChildren = [];
  streams = [];
  tasklistOutput = "";
  psOutput = "";
  commandExitCode = 0;
  emitCommandError = false;
  holdCommands = false;
  heldCommands = [];
  spawnedCommands = [];
  tracked = [];
  platformSpy = null;
  killSpy = null;
  setPlatform(originalPlatform);
  hoisted.createWriteStream.mockImplementation(() => {
    const stream = new FakeStream();
    streams.push(stream);
    return stream;
  });
  hoisted.spawn.mockImplementation((command: string, args: string[] = []) =>
    fakeSpawn(command, args),
  );
  hoisted.existsSync.mockReturnValue(true);
  hoisted.readFile.mockImplementation(async () => "");
  hoisted.generateBotFiles.mockReturnValue({ "bot.py": "# bot" });
  hoisted.mediaAssetsForFlow.mockResolvedValue({ files: {}, missing: [] });
  hoisted.db.getUserById.mockReturnValue({ id: "u1", email: "a@b.test" });
  hoisted.db.getUserLocale.mockReturnValue("en");
  hoisted.db.getUserBotDownEmail.mockReturnValue(true);
  hoisted.db.listBotHostings.mockReturnValue([]);
  hoisted.db.getBotHosting.mockReturnValue(null);
  hoisted.db.readBotHostingLogTail.mockReturnValue("");
  hoisted.db.getBotSecretValues.mockReturnValue({});
  hoisted.db.getBot.mockReturnValue(undefined);
  hoisted.db.getBotVersion.mockReturnValue(undefined);
  hoisted.sendEmail.mockResolvedValue(true);
  hoisted.db.saveBotHosting.mockImplementation(() => undefined);
  hoisted.db.appendBotHostingLogs.mockImplementation(() => undefined);
  hoisted.db.pruneBotHostingLogs.mockImplementation(() => undefined);
  hoisted.db.recordBotAnalyticsEvent.mockImplementation(() => undefined);
  hoisted.db.addBotHostingAlert.mockImplementation(() => undefined);
  hoisted.db.createMail.mockImplementation(() => undefined);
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

afterEach(async () => {
  vi.useRealTimers();
  for (const botId of tracked) {
    await hosting.removeHosting(botId);
  }
  platformSpy?.mockRestore();
  killSpy?.mockRestore();
  setPlatform(originalPlatform);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function startAndSpawn(botId: string, extra: Record<string, unknown> = {}) {
  track(botId);
  await hosting.startHosting(opts(botId, extra));
  await settle();
  const child = botChildren.at(-1)!;
  child.emit("spawn");
  await settle();
  return child;
}

describe("hosting edges: startup and project writing", () => {
  it("stops an existing bot before starting again", async () => {
    await startAndSpawn("restart");
    await hosting.startHosting(opts("restart"));
    await settle();
    expect(botChildren.length).toBe(2);
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "restart", status: "stopped" }),
    );
  });

  it("degrades webhook to polling without a public URL or when disabled", async () => {
    delete process.env["APP_BASE_URL"];
    await startAndSpawn("no-url", { mode: "webhook" });
    expect((await hosting.readHostingState("no-url")).mode).toBe("polling");

    process.env["APP_BASE_URL"] = "https://app.test";
    const settings = defaultSettings();
    settings.hosting.webhookEnabled = false;
    hoisted.settings.mockReturnValue(settings);
    await startAndSpawn("disabled", { mode: "webhook" });
    expect((await hosting.readHostingState("disabled")).mode).toBe("polling");
  });

  it("reuses a supplied webhook port and secret and writes media files", async () => {
    hoisted.mediaAssetsForFlow.mockResolvedValue({
      files: {
        "media/with.ext.png": new Uint8Array([1]),
        "media/noext": new Uint8Array([2]),
      },
      missing: [],
    });
    await startAndSpawn("hook-pre", {
      mode: "webhook",
      webhookPort: 3210,
      webhookSecret: "sekret",
    });
    const state = await hosting.readHostingState("hook-pre");
    expect(state.mode).toBe("webhook");
    expect(hoisted.writeFileSync).toHaveBeenCalledWith(
      expect.stringContaining("hook-pre"),
      new Uint8Array([1]),
    );
    expect(hoisted.generateBotFiles).toHaveBeenCalledWith(
      "Helper",
      FLOW,
      "single",
      "telegram",
      expect.objectContaining({
        webhook: expect.objectContaining({ port: 3210, secret: "sekret" }),
      }),
    );
    const generatedOpts = hoisted.generateBotFiles.mock.calls.at(-1)![4] as unknown as {
      mediaPaths: Map<string, string>;
    };
    expect(generatedOpts.mediaPaths.get("with.ext")).toBe("media/with.ext.png");
    expect(generatedOpts.mediaPaths.get("noext")).toBe("media/noext");
  });

  it("rejects allocatePort errors from the server", async () => {
    hoisted.createServer.mockImplementationOnce(() => ({
      once: (event: string, cb: (err: Error) => void) => {
        if (event === "error") cb(new Error("no ports"));
      },
      listen: vi.fn(),
      address: () => ({ port: 0 }),
      close: vi.fn(),
    }));
    await expect(hosting.startHosting(opts("bad-port", { mode: "webhook" }))).rejects.toThrow(
      "no ports",
    );
  });

  it("handles a non-object address or missing port from allocatePort", async () => {
    hoisted.createServer.mockImplementationOnce(() => ({
      once: vi.fn(),
      listen: (_port: number, _host: string, cb: () => void) => cb(),
      address: () => "bad",
      close: (cb: () => void) => cb(),
    }));
    await expect(hosting.startHosting(opts("no-port", { mode: "webhook" }))).rejects.toThrow(
      "no free port",
    );
  });

  it("reports a venv command failure and schedules a restart", async () => {
    const settings = defaultSettings();
    settings.hosting.maxRestartAttempts = 1;
    hoisted.settings.mockReturnValue(settings);
    hoisted.existsSync.mockImplementation((file: string) => file.endsWith("python.exe"));
    commandExitCode = 1;
    track("venv-fail");
    await hosting.startHosting(opts("venv-fail", { resume: true }));
    await settle();
    await settle();
    const state = await hosting.readHostingState("venv-fail");
    expect(state.status).toBe("starting");
    expect(state.lastError).toContain("install failed");
  });

  it("turns a thrown spawn during venv setup into a string error", async () => {
    const settings = defaultSettings();
    settings.hosting.maxRestartAttempts = 1;
    hoisted.settings.mockReturnValue(settings);
    // Match the venv interpreter on every platform: Windows uses
    // Scripts/python.exe, Linux and macOS use bin/python.
    hoisted.existsSync.mockImplementation((file: string) =>
      path.basename(file).startsWith("python"),
    );
    hoisted.spawn.mockImplementationOnce(() => {
      throw "spawn blew up";
    });
    track("throw-venv");
    await hosting.startHosting(opts("throw-venv", { resume: true }));
    await settle();
    await settle();
    const state = await hosting.readHostingState("throw-venv");
    expect(state.status).toBe("starting");
    expect(state.lastError).toContain("Installing bot runtime dependencies");
  });

  it("creates a missing venv with the configured Python and stops cleanly mid-setup", async () => {
    const settings = defaultSettings();
    settings.pythonPath = "/custom/python";
    hoisted.settings.mockReturnValue(settings);
    hoisted.existsSync.mockImplementation((file: string) => {
      if (file.endsWith(".deps-ok")) return false;
      if (file.includes(`${path.sep}venv`)) return false;
      return true;
    });
    holdCommands = true;
    track("venv");
    await hosting.startHosting(opts("venv", { resume: true }));
    await settle();
    const venvCall = spawnedCommands.find((c) => c.args.includes("venv"));
    expect(venvCall?.command).toBe("/custom/python");
    expect(heldCommands.length).toBe(1);

    await hosting.stopHosting("venv");
    heldCommands[0]!.emit("exit", 0);
    await settle();
    const pipCall = spawnedCommands.find((c) => c.args.includes("pip"));
    expect(pipCall?.args).toEqual(expect.arrayContaining(["install"]));
    heldCommands[1]!.emit("exit", 0);
    await settle();
    await settle();
    expect(hoisted.writeFileSync).toHaveBeenCalledWith(
      expect.stringMatching(/\.deps-ok$/),
      expect.any(String),
      "utf8",
    );
    const state = await hosting.readHostingState("venv");
    expect(state.status).toBe("stopped");
    holdCommands = false;
  });
});

describe("hosting edges: logs and rotation", () => {
  it("handles analytics failures, periodic pruning and oversized partial buffers", async () => {
    const child = await startAndSpawn("logs");
    hoisted.db.recordBotAnalyticsEvent.mockImplementationOnce(() => {
      throw new Error("bad analytics");
    });
    child.stdout!.emit(
      "data",
      Buffer.from(
        '__AC_ANALYTICS__ {"kind":"message","x":"y"}\n' + "line\n".repeat(205) + "x".repeat(70_000),
      ),
    );
    await settle();
    const firstRead = await hosting.readHostingLog("logs");
    expect(typeof firstRead).toBe("string");

    hoisted.db.appendBotHostingLogs.mockImplementationOnce(() => {
      throw new Error("db down");
    });
    child.stdout!.emit("data", Buffer.from("after\n"));
    const secondRead = await hosting.readHostingLog("logs");
    expect(typeof secondRead).toBe("string");
  });

  it("returns early for an empty log flush and tolerates stream errors", async () => {
    await startAndSpawn("empty-log");
    await hosting.readHostingLog("empty-log");
    hoisted.db.appendBotHostingLogs.mockClear();
    await hosting.readHostingLog("empty-log");
    expect(hoisted.db.appendBotHostingLogs).not.toHaveBeenCalled();
  });

  it("rotates logs and reopens the stream while running", async () => {
    const child = await startAndSpawn("rotate");
    const stream = streams.at(-1)!;
    stream.bytesWritten = 20_000_000;
    child.stdout!.emit("data", Buffer.from("trigger\n"));
    await settle();
    await settle();
    expect(hoisted.renameSync).toHaveBeenCalledWith(
      expect.stringContaining("hosting.log"),
      expect.stringContaining("hosting.log.1"),
    );
    expect(streams.some((item) => item.chunks.join("").includes("Log rotated."))).toBe(true);
  });

  it("does not reopen a rotated stream after stopping", async () => {
    const child = await startAndSpawn("rotate-stop");
    const stream = streams.at(-1)!;
    stream.bytesWritten = 20_000_000;
    await hosting.stopHosting("rotate-stop");
    child.stdout!.emit("data", Buffer.from("late\n"));
    await settle();
    await settle();
    expect(hoisted.log.error).not.toHaveBeenCalledWith(
      "Failed to rotate hosting log",
      expect.anything(),
    );
  });

  it("logs and reopens on rotation errors and skips keeping when disabled", async () => {
    const child = await startAndSpawn("rotate-error");
    hoisted.renameSync.mockImplementationOnce(() => {
      throw new Error("locked");
    });
    const stream = streams.at(-1)!;
    stream.bytesWritten = 20_000_000;
    child.stdout!.emit("data", Buffer.from("trigger\n"));
    await settle();
    await settle();
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to rotate hosting log",
      expect.objectContaining({ botId: "rotate-error" }),
    );

    const settings = defaultSettings();
    settings.hosting.logRotateFiles = 0;
    hoisted.settings.mockReturnValue(settings);
    const child2 = await startAndSpawn("rotate-none");
    const stream2 = streams.at(-1)!;
    stream2.bytesWritten = 20_000_000;
    child2.stdout!.emit("data", Buffer.from("trigger\n"));
    await settle();
    await settle();
    expect(hoisted.rmSync).not.toHaveBeenCalledWith(
      expect.stringContaining("rotate-none"),
      expect.anything(),
    );
  });

  it("reads logs from db, partial data, file fallback and errors", async () => {
    const child = await startAndSpawn("read-log");
    child.stdout!.emit("data", Buffer.from("partial"));
    hoisted.db.readBotHostingLogTail.mockReturnValueOnce("from-db");
    expect(await hosting.readHostingLog("read-log")).toBe("from-db\npartial");

    hoisted.db.readBotHostingLogTail.mockReturnValueOnce("");
    expect(await hosting.readHostingLog("read-log")).toBe("partial");

    await hosting.stopHosting("read-log");
    hoisted.db.readBotHostingLogTail.mockReturnValueOnce("");
    hoisted.existsSync.mockReturnValueOnce(true);
    hoisted.readFileSync.mockReturnValueOnce("file-line\n__AC_ANALYTICS__ {}\n");
    expect(await hosting.readHostingLog("read-log")).toBe("file-line");

    hoisted.db.readBotHostingLogTail.mockReturnValueOnce("");
    hoisted.existsSync.mockReturnValueOnce(false);
    expect(await hosting.readHostingLog("missing-file")).toBe("");

    hoisted.db.readBotHostingLogTail.mockImplementationOnce(() => {
      throw new Error("db failed");
    });
    hoisted.existsSync.mockReturnValueOnce(false);
    expect(await hosting.readHostingLog("db-fail")).toBe("");
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to read hosting logs",
      expect.objectContaining({ botId: "db-fail" }),
    );

    hoisted.db.readBotHostingLogTail.mockReturnValueOnce("");
    hoisted.existsSync.mockReturnValueOnce(true);
    hoisted.readFileSync.mockImplementationOnce(() => {
      throw new Error("read failed");
    });
    expect(await hosting.readHostingLog("read-fail")).toBe("");
  });
});

describe("hosting edges: state persistence and notifications", () => {
  it("reports a missing user without sending mail and tolerates failures", async () => {
    hoisted.db.getUserById.mockReturnValue(null as never);
    await startAndSpawn("no-user", { restartAttempts: 5 });
    const child = botChildren.at(-1)!;
    child.emit("exit", 1, null);
    await settle();
    await settle();
    expect((await hosting.readHostingState("no-user")).status).toBe("error");
  });

  it("allows the next alert email after the 30 minute cooldown", () => {
    expect(hosting.claimAlertEmailSlot("cooldown-unit", 1_000)).toBe(true);
    expect(hosting.claimAlertEmailSlot("cooldown-unit", 1_000 + 29 * 60_000)).toBe(false);
    expect(hosting.claimAlertEmailSlot("cooldown-unit", 1_000 + 30 * 60_000)).toBe(true);
    expect(hosting.claimAlertEmailSlot("other-bot", 1_000)).toBe(true);
  });

  it("sends crash mail and logs email failures", async () => {
    await startAndSpawn("crash-mail");
    hoisted.sendEmail.mockRejectedValueOnce(new Error("smtp down"));
    const child = botChildren.at(-1)!;
    child.emit("exit", 1, null);
    await settle();
    await settle();
    expect((await hosting.readHostingState("crash-mail")).status).toBe("starting");
  });

  it("looks up persisted state and handles database errors", async () => {
    expect(await hosting.readHostingState("none")).toEqual(
      expect.objectContaining({ status: "stopped", pid: null }),
    );

    hoisted.db.getBotHosting.mockReturnValueOnce({
      bot_id: "persisted",
      status: "starting",
      pid: 1,
      started_at: null,
      stopped_at: null,
      last_error: null,
      version_id: "v1",
      mode: "webhook",
      restarts: null,
      health_ok: 0,
      health_checked_at: "2026-01-01T00:00:00.000Z",
      health_error: "bad",
      desired_running: 0,
      restart_attempts: 0,
    });
    const stale = await hosting.readHostingState("persisted");
    expect(stale.status).toBe("stopped");
    expect(stale.versionId).toBe("v1");
    expect(stale.health.ok).toBe(false);

    hoisted.db.getBotHosting.mockReturnValueOnce({
      bot_id: "stopped-row",
      status: "stopped",
      pid: null,
      started_at: null,
      stopped_at: null,
      last_error: null,
      version_id: null,
      mode: "polling",
      restarts: 3,
      health_ok: null,
      health_checked_at: null,
      health_error: null,
      desired_running: 0,
      restart_attempts: 0,
    });
    const row = await hosting.readHostingState("stopped-row");
    expect(row.status).toBe("stopped");
    expect(row.restarts).toBe(3);
    expect(row.health.ok).toBeNull();

    hoisted.db.getBotHosting.mockImplementationOnce(() => {
      throw new Error("db down");
    });
    expect((await hosting.readHostingState("db-down")).status).toBe("stopped");
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to read hosting state",
      expect.objectContaining({ botId: "db-down" }),
    );
  });

  it("clears stale state for stopped bots and tolerates failures", async () => {
    hoisted.db.getBotHosting.mockReturnValueOnce({ bot_id: "stale" });
    await hosting.stopHosting("stale");
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "stale", status: "stopped" }),
    );

    hoisted.db.getBotHosting.mockReturnValueOnce(null);
    await hosting.stopHosting("no-row");
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledTimes(1);

    hoisted.db.getBotHosting.mockImplementationOnce(() => {
      throw new Error("db down");
    });
    await hosting.stopHosting("stop-db-down");
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to clear hosting state",
      expect.objectContaining({ botId: "stop-db-down" }),
    );
  });

  it("removeHosting tolerates fs and db failures", async () => {
    hoisted.rmSync.mockImplementationOnce(() => {
      throw new Error("rm failed");
    });
    hoisted.db.deleteBotHosting.mockImplementationOnce(() => {
      throw new Error("delete failed");
    });
    await hosting.removeHosting("remove-fail");
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to remove hosting directory",
      expect.objectContaining({ botId: "remove-fail" }),
    );
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to delete hosting row",
      expect.objectContaining({ botId: "remove-fail" }),
    );
  });

  it("clears Telegram webhook on stop and ignores network failures", async () => {
    await startAndSpawn("clear-hook", { mode: "webhook" });
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await hosting.stopHosting("clear-hook");
    await settle();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/deleteWebhook"),
      expect.anything(),
    );
  });
});

describe("hosting edges: webhook proxy", () => {
  it("proxies chunked bodies, defaults content type and maps upstream errors", async () => {
    await startAndSpawn("proxy", { mode: "webhook", webhookSecret: "s" });
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.close();
      },
    });
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 502 }));
    const bad = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body, duplex: "half" } as never),
      "proxy",
      "s",
    );
    expect(bad.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("127.0.0.1:5555"),
      expect.objectContaining({
        headers: expect.objectContaining({ "content-type": "application/json" }),
      }),
    );

    fetchMock.mockRejectedValueOnce(new Error("refused"));
    const unreachable = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "hi",
      }),
      "proxy",
      "s",
    );
    expect(unreachable.status).toBe(502);
  });

  it("rejects streamed bodies above the limit and handles empty bodies", async () => {
    await startAndSpawn("proxy-big", { mode: "webhook", webhookSecret: "s" });
    const big = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(600_000));
        controller.enqueue(new Uint8Array(600_000));
        controller.close();
      },
    });
    const res = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST", body: big, duplex: "half" } as never),
      "proxy-big",
      "s",
    );
    expect(res.status).toBe(413);

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 200 }));
    const empty = await hosting.handleHostingWebhook(
      new Request("https://app.test/x", { method: "POST" }),
      "proxy-big",
      "s",
    );
    expect(empty.status).toBe(200);
  });
});

describe("hosting edges: watcher and health checks", () => {
  it("samples linux processes and enforces memory limits", async () => {
    setPlatform("linux");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    settings.hosting.telegramMemoryMb = 1;
    hoisted.settings.mockReturnValue(settings);
    hoisted.readFile.mockImplementation(async (file: string) => {
      if (file.endsWith("/status")) return "VmRSS: 20480 kB\n";
      return "1 (bot) S 1 2 3 4 5 6 7 8 9 10 100 200\n";
    });
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("mem-limit");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const state = await hosting.readHostingState("mem-limit");
    expect(state.status).toBe("error");
    expect(state.lastError).toContain("Memory limit exceeded");
  });

  it("samples linux CPU usage and kills bots over the CPU limit", async () => {
    setPlatform("linux");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    settings.hosting.cpuPercent = 10;
    hoisted.settings.mockReturnValue(settings);
    let ticks = 100000;
    hoisted.readFile.mockImplementation(async (file: string) => {
      if (file.endsWith("/status")) return "VmRSS: 1024 kB\n";
      ticks += 100000;
      return `1 (bot) S 1 2 3 4 5 6 7 8 9 10 ${ticks} ${ticks}\n`;
    });
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("cpu-limit");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    const state = await hosting.readHostingState("cpu-limit");
    expect(state.lastError).toContain("CPU limit exceeded");
  });

  it("returns null from linux sampling when fields are malformed", async () => {
    setPlatform("linux");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    hoisted.settings.mockReturnValue(settings);
    hoisted.readFile.mockImplementation(async (file: string) => {
      if (file.endsWith("/status")) return "no rss";
      return "bad stat";
    });
    await startAndSpawn("bad-sample");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("bad-sample")).status).toBe("running");
  });

  it("uses tasklist on Windows and ignores bad memory output", async () => {
    setPlatform("win32");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    settings.hosting.telegramMemoryMb = 1;
    hoisted.settings.mockReturnValue(settings);
    tasklistOutput = '"python.exe","4242","Console","1","20,480 K"';
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);
    await startAndSpawn("win-sample");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const state = await hosting.readHostingState("win-sample");
    expect(state.status).toBe("error");
    expect(state.lastError).toContain("Memory limit exceeded");
  });

  it("ignores Windows samples without memory or matching fields", async () => {
    setPlatform("win32");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    hoisted.settings.mockReturnValue(settings);
    tasklistOutput = '"python.exe","4242","Console","1","N/A"';
    await startAndSpawn("win-bad");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("win-bad")).status).toBe("running");
  });

  it("uses ps on macOS and parses CPU time", async () => {
    setPlatform("darwin");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    settings.hosting.cpuPercent = 1;
    hoisted.settings.mockReturnValue(settings);
    const psValues = ["20480 00:00:10", "20480 00:00:30"];
    let psIndex = 0;
    hoisted.spawn.mockImplementation((command: string, args: string[] = []) => {
      if (command === "ps") {
        const child = new FakeChild(1);
        const value = psValues[Math.min(psIndex++, psValues.length - 1)]!;
        void nextMicrotask(() => {
          child.stdout.emit("data", Buffer.from(value));
          child.emit("exit", 0);
        });
        return child;
      }
      return fakeSpawn(command, args);
    });
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 9000) throw new Error("gone");
      return true;
    });
    await startAndSpawn("mac");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    const state = await hosting.readHostingState("mac");
    expect(state.lastError).toContain("CPU limit");
  });

  it("handles empty ps output and invalid ps time on macOS", async () => {
    setPlatform("darwin");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    hoisted.settings.mockReturnValue(settings);
    psOutput = "";
    await startAndSpawn("mac-empty");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("mac-empty")).status).toBe("running");

    psOutput = "20480 bad";
    await startAndSpawn("mac-bad-time");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("mac-bad-time")).status).toBe("running");
  });

  it("handles unsupported platforms and read errors", async () => {
    setPlatform("aix");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    hoisted.settings.mockReturnValue(settings);
    await startAndSpawn("other-platform");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("other-platform")).status).toBe("running");

    setPlatform("linux");
    hoisted.readFile.mockRejectedValueOnce(new Error("gone"));
    await startAndSpawn("read-error");
    await vi.advanceTimersByTimeAsync(20);
    expect((await hosting.readHostingState("read-error")).status).toBe("running");
  });

  it("checks Telegram health, alerts, restarts and recovers", async () => {
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.healthCheckMs = 10;
    settings.hosting.healthFailureThreshold = 2;
    settings.hosting.resourcePollMs = 60_000;
    hoisted.settings.mockReturnValue(settings);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, description: "bad token" }), { status: 400 }),
      )
      .mockResolvedValueOnce(new Response("oops", { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("health-tg");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    expect((await hosting.readHostingState("health-tg")).health.ok).toBe(true);

    await vi.advanceTimersByTimeAsync(10);
    await settle();
    expect((await hosting.readHostingState("health-tg")).health.failures).toBe(1);

    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const down = await hosting.readHostingState("health-tg");
    expect(down.status).toBe("error");
    expect(down.lastError).toContain("Health check failed 2 times");

    botChildren.at(-1)!.emit("exit", 1, null);
    await settle();
    await vi.advanceTimersByTimeAsync(2100);
    await settle();
    const restarted = botChildren.at(-1)!;
    restarted.emit("spawn");
    await settle();
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const recovered = await hosting.readHostingState("health-tg");
    expect(recovered.health.ok).toBe(true);
    expect(hoisted.db.addBotHostingAlert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "recovered", severity: "info" }),
    );
  });

  it("throttles repeated health alerts and redacts tokens from probe errors", async () => {
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.healthCheckMs = 10;
    settings.hosting.healthFailureThreshold = 1;
    hoisted.settings.mockReturnValue(settings);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockRejectedValue(new Error("token 123456789:abcdefghij leaked"));
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("health-throttle");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const first = await hosting.readHostingState("health-throttle");
    expect(first.status).toBe("error");
    expect(first.health.error).toContain("***");
    expect(first.health.error).not.toContain("123456789:abcdefghij");
    botChildren.at(-1)!.emit("exit", 1, null);
    await settle();
    await vi.advanceTimersByTimeAsync(2100);
    await settle();
    botChildren.at(-1)!.emit("spawn");
    await settle();
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    expect((await hosting.readHostingState("health-throttle")).status).toBe("error");
  });

  it("checks Discord health and handles plain string errors", async () => {
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.healthCheckMs = 10;
    settings.hosting.healthFailureThreshold = 1;
    hoisted.settings.mockReturnValue(settings);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 200 }))
      .mockResolvedValueOnce(new Response("nope", { status: 401 }))
      .mockRejectedValueOnce("plain error");
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("health-discord", { platform: "discord", tokenName: "DISCORD_TOKEN" });
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    expect((await hosting.readHostingState("health-discord")).health.ok).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    expect((await hosting.readHostingState("health-discord")).lastError).toContain("Discord API");
  });
});

describe("hosting edges: lifecycle failures", () => {
  it("handles spawn errors and signals after the bot stopped", async () => {
    const settings = defaultSettings();
    settings.hosting.maxRestartAttempts = 5;
    hoisted.settings.mockReturnValue(settings);
    track("spawn-error");
    await hosting.startHosting(opts("spawn-error"));
    await settle();
    const child = botChildren.at(-1)!;
    child.emit("error", new Error("no python"));
    await settle();
    const state = await hosting.readHostingState("spawn-error");
    expect(state.status).toBe("starting");
    expect(state.lastError).toContain("no python");
  });

  it("handles child error while stopping", async () => {
    track("error-stop");
    await hosting.startHosting(opts("error-stop"));
    await settle();
    const child = botChildren.at(-1)!;
    await hosting.stopHosting("error-stop");
    child.emit("error", new Error("late"));
    await settle();
    expect((await hosting.readHostingState("error-stop")).status).toBe("stopped");
  });

  it("handles killReason errors and exits without restarting", async () => {
    setPlatform("linux");
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.resourcePollMs = 10;
    settings.hosting.telegramMemoryMb = 1;
    hoisted.settings.mockReturnValue(settings);
    hoisted.readFile.mockImplementation(async (file: string) =>
      file.endsWith("/status") ? "VmRSS: 4096 kB\n" : "1 (bot) S 1 2 3 4 5 6 7 8 9 10 1 1\n",
    );
    killSpy = vi.spyOn(process, "kill").mockImplementation((pid: number) => {
      if (pid === 4242) throw new Error("gone");
      return true;
    });
    await startAndSpawn("kill-exit");
    await vi.advanceTimersByTimeAsync(10);
    await settle();
    await settle();
    const child = botChildren.at(-1)!;
    child.emit("exit", 0, null);
    await settle();
    const state = await hosting.readHostingState("kill-exit");
    expect(state.status).toBe("error");
    expect(state.lastError).toContain("Memory limit");
  });

  it("reports signal exits and cleans up events for removed bots", async () => {
    const settings = defaultSettings();
    settings.hosting.maxRestartAttempts = 5;
    hoisted.settings.mockReturnValue(settings);
    track("signal-exit");
    await hosting.startHosting(opts("signal-exit"));
    await settle();
    const child = botChildren.at(-1)!;
    child.emit("spawn");
    child.emit("exit", null, "SIGTERM");
    await settle();
    const state = await hosting.readHostingState("signal-exit");
    expect(state.status).toBe("starting");
    expect(state.restarts).toBe(1);

    track("removed-events");
    await hosting.startHosting(opts("removed-events"));
    await settle();
    const late = botChildren.at(-1)!;
    await hosting.stopHosting("removed-events");
    await hosting.removeHosting("removed-events");
    late.emit("spawn");
    late.emit("error", new Error("late"));
    late.emit("exit", 1, null);
    await settle();
    expect((await hosting.readHostingState("removed-events")).status).toBe("stopped");
  });

  it("marks a restarted bot stable and persists zero attempts", async () => {
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.stableMs = 10;
    hoisted.settings.mockReturnValue(settings);
    await startAndSpawn("stable", { restartAttempts: 2 });
    await vi.advanceTimersByTimeAsync(10);
    expect(hoisted.db.saveBotHosting).toHaveBeenLastCalledWith(
      expect.objectContaining({ bot_id: "stable", restart_attempts: 0 }),
    );
  });

  it("does not mark stable when attempts are already zero", async () => {
    vi.useFakeTimers();
    const settings = defaultSettings();
    settings.hosting.stableMs = 10;
    hoisted.settings.mockReturnValue(settings);
    await startAndSpawn("stable-zero");
    hoisted.db.saveBotHosting.mockClear();
    await vi.advanceTimersByTimeAsync(10);
    expect(hoisted.db.saveBotHosting).not.toHaveBeenCalled();
  });

  it("killTree handles missing POSIX processes and forced SIGKILL", async () => {
    setPlatform("linux");
    vi.useFakeTimers();
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => {
      throw new Error("gone");
    });
    track("kill-gone");
    await hosting.startHosting(opts("kill-gone"));
    await settle();
    botChildren.at(-1)!.emit("spawn");
    await hosting.stopHosting("kill-gone");
    expect(hoisted.spawn).not.toHaveBeenCalledWith(
      "taskkill",
      expect.anything(),
      expect.anything(),
    );

    killSpy.mockReset();
    let alive = true;
    killSpy.mockImplementation((_pid: number, signal?: string | number) => {
      if (signal === "SIGTERM") return true;
      if (signal === 0) {
        if (alive) return true;
        throw new Error("gone");
      }
      if (signal === "SIGKILL") {
        alive = false;
        return true;
      }
      return true;
    });
    track("kill-force");
    await hosting.startHosting(opts("kill-force"));
    await settle();
    botChildren.at(-1)!.emit("spawn");
    const stopping = hosting.stopHosting("kill-force");
    await vi.advanceTimersByTimeAsync(600);
    await stopping;
    expect(killSpy).toHaveBeenCalledWith(9000, "SIGKILL");
  });
});

async function freshHosting() {
  vi.resetModules();
  return import("@/lib/hosting.server");
}

describe("hosting edges: reconcile", () => {
  it("kills orphaned processes on linux, darwin and windows", async () => {
    const fresh = await freshHosting();
    const row = {
      bot_id: "orphan",
      user_id: "u1",
      desired_running: 0,
      status: "running",
      pid: 777,
      restart_attempts: 0,
      mode: "polling",
      version_id: null,
    };
    hoisted.db.listBotHostings.mockReturnValue([row] as never);
    killSpy = vi
      .spyOn(process, "kill")
      .mockImplementation((_pid: number, signal?: string | number) => {
        if (signal === 0) return true;
        if (signal === "SIGTERM") throw new Error("gone");
        return true;
      });
    setPlatform("linux");
    hoisted.readFile.mockImplementation(async (file: string) =>
      file.endsWith("cmdline") ? "/usr/bin/python\u0000bot.py\u0000" : "",
    );
    await fresh.reconcileHosting();
    expect(hoisted.log.info).toHaveBeenCalledWith(
      "Killing orphaned bot process",
      expect.objectContaining({ botId: "orphan" }),
    );
  });

  it("detects orphans with ps on macOS and tasklist on Windows", async () => {
    setPlatform("darwin");
    psOutput = "python bot.py";
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);
    hoisted.db.listBotHostings.mockReturnValue([
      { bot_id: "mac-orphan", user_id: "u1", desired_running: 0, status: "running", pid: 778 },
    ] as never);
    const mac = await freshHosting();
    await mac.reconcileHosting();
    expect(hoisted.spawn).toHaveBeenCalledWith("ps", expect.any(Array), expect.anything());

    setPlatform("win32");
    tasklistOutput = '"python.exe","779","Console","1","10 K"';
    killSpy.mockRestore();
    killSpy = vi.spyOn(process, "kill").mockImplementation(() => true);
    hoisted.db.listBotHostings.mockReturnValue([
      { bot_id: "win-orphan", user_id: "u1", desired_running: 0, status: "running", pid: 779 },
    ] as never);
    const win = await freshHosting();
    await win.reconcileHosting();
    expect(hoisted.spawn).toHaveBeenCalledWith("tasklist", expect.any(Array), expect.anything());

    setPlatform("aix");
    const other = await freshHosting();
    await other.reconcileHosting();
  });

  it("fails resume for exhausted attempts, missing bots, tokens, versions and flows", async () => {
    const fresh = await freshHosting();
    const base = {
      user_id: "u1",
      desired_running: 1,
      status: "stopped",
      pid: null,
      restart_attempts: 0,
      mode: "polling",
      version_id: null,
    };
    hoisted.db.listBotHostings.mockReturnValue([
      { ...base, bot_id: "giveup", restart_attempts: 99 },
      { ...base, bot_id: "gone" },
      { ...base, bot_id: "no-token" },
      { ...base, bot_id: "bad-version", version_id: "v1" },
      { ...base, bot_id: "bad-flow" },
    ] as never);
    hoisted.db.getBot.mockImplementation((_userId: string, botId: string) => {
      if (botId === "gone") return undefined;
      if (botId === "bad-flow") {
        return { id: "bad-flow", platform: "telegram", name: "B", flow: "{broken" };
      }
      return {
        id: botId,
        platform: botId === "no-token" ? "discord" : "telegram",
        name: "B",
        flow: JSON.stringify(FLOW),
      };
    });
    hoisted.db.getBotSecretValues.mockImplementation((botId: string, names: string[]) => {
      if (botId === "no-token") return {};
      if (names.includes("BOT_TOKEN")) return { BOT_TOKEN: "  tok-123456789 " };
      return {};
    });
    hoisted.db.getBotVersion.mockReturnValue(undefined);
    await fresh.reconcileHosting();
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "giveup", status: "error" }),
    );
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "gone", status: "error" }),
    );
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "no-token", status: "error" }),
    );
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "bad-version", status: "error" }),
    );
  });

  it("resumes valid bots with saved versions, stored tokens and reports failures", async () => {
    const fresh = await freshHosting();
    hoisted.db.listBotHostings.mockReturnValue([
      {
        bot_id: "resume-ok",
        user_id: "u1",
        desired_running: 1,
        status: "stopped",
        pid: null,
        restart_attempts: 0,
        mode: "webhook",
        version_id: "v1",
        webhook_port: 1234,
        webhook_secret: "whsec",
        restarts: 2,
      },
      {
        bot_id: "resume-fail",
        user_id: "u1",
        desired_running: 1,
        status: "stopped",
        pid: null,
        restart_attempts: 0,
        mode: "polling",
        version_id: null,
      },
    ] as never);
    hoisted.db.getBot.mockImplementation((_userId: string, botId: string) => ({
      id: botId,
      platform: "telegram",
      name: "Resume",
      flow: JSON.stringify(FLOW),
    }));
    hoisted.db.getBotVersion.mockReturnValue({ id: "v1", flow: JSON.stringify(FLOW) } as never);
    hoisted.db.getBotSecretValues.mockReturnValue({ TELEGRAM_TOKEN: "  tok-123456789 " });
    hoisted.generateBotFiles.mockImplementation((name: string) => {
      if (name === "Resume" && botChildren.length > 0) throw new Error("write failed");
      return { "bot.py": "# bot" };
    });
    await fresh.reconcileHosting();
    await settle();
    expect(hoisted.log.info).toHaveBeenCalledWith(
      "Resumed bot after server restart",
      expect.objectContaining({ botId: "resume-ok" }),
    );
    expect(hoisted.db.saveBotHosting).toHaveBeenCalledWith(
      expect.objectContaining({ bot_id: "resume-fail", status: "error" }),
    );
    await fresh.removeHosting("resume-fail");
    await fresh.removeHosting("resume-ok");
  });

  it("logs reconcile failures and retries on the next call", async () => {
    const fresh = await freshHosting();
    hoisted.db.listBotHostings.mockImplementationOnce(() => {
      throw new Error("db locked");
    });
    await fresh.reconcileHosting();
    expect(hoisted.log.error).toHaveBeenCalledWith(
      "Failed to reconcile bot hosting",
      expect.anything(),
    );
    hoisted.db.listBotHostings.mockReturnValue([]);
    await fresh.reconcileHosting();
    expect(hoisted.db.listBotHostings).toHaveBeenCalledTimes(2);
  });

  it("returns early when there are no hosting rows", async () => {
    const fresh = await freshHosting();
    hoisted.db.listBotHostings.mockReturnValue([]);
    hoisted.db.saveBotHosting.mockClear();
    await fresh.reconcileHosting();
    expect(hoisted.db.saveBotHosting).not.toHaveBeenCalled();
  });
});

describe("hosting edges: extra branches", () => {
  it("handles concurrent log rotation and missing old log files", async () => {
    const child = await startAndSpawn("rotate-false");
    hoisted.existsSync.mockImplementation(
      (file: string) => !path.basename(file).startsWith("hosting.log"),
    );
    const stream = streams.at(-1)!;
    stream.bytesWritten = 20_000_000;
    child.stdout!.emit("data", Buffer.from("one\n"));
    child.stdout!.emit("data", Buffer.from("two\n"));
    await settle();
    await settle();
    expect(hoisted.renameSync).not.toHaveBeenCalled();
  });

  it("does not reopen a log when stop starts while rotation is still closing", async () => {
    const child = await startAndSpawn("rotate-stop-mid");
    const stream = streams.at(-1)!;
    let finish: (() => void) | undefined;
    stream.end = (cb?: () => void) => {
      finish = cb;
    };
    stream.bytesWritten = 20_000_000;
    child.stdout!.emit("data", Buffer.from("trigger\n"));
    await hosting.stopHosting("rotate-stop-mid");
    finish?.();
    await settle();
    expect(hoisted.log.error).not.toHaveBeenCalledWith(
      "Failed to rotate hosting log",
      expect.anything(),
    );
  });

  it("flushes when one chunk contains more lines than the batch limit", async () => {
    const child = await startAndSpawn("big-batch");
    hoisted.db.appendBotHostingLogs.mockClear();
    child.stdout!.emit("data", Buffer.from("line\n".repeat(205)));
    await settle();
    expect(hoisted.db.appendBotHostingLogs).toHaveBeenCalled();
  });

  it("skips orphan handling when a stored pid is not a hosted bot", async () => {
    setPlatform("aix");
    const fresh = await freshHosting();
    hoisted.db.listBotHostings.mockReturnValue([
      { bot_id: "dead", user_id: "u1", desired_running: 1, status: "stopped", pid: 4321 },
    ] as never);
    await fresh.reconcileHosting();
    expect(hoisted.log.info).not.toHaveBeenCalledWith(
      "Killing orphaned bot process",
      expect.anything(),
    );
  });
});
