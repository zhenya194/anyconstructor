import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Integration-style test: real SQLite rows (so foreign keys hold) and a real
// email.server, with only nodemailer, filesystem side effects outside the temp
// dir and child processes mocked. Guards the bot-crash email opt-out.
const hoisted = vi.hoisted(() => ({
  sent: [] as { to: string; subject: string; text: string }[],
  spawn: vi.fn(),
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("node:child_process", () => ({
  default: { spawn: hoisted.spawn },
  spawn: hoisted.spawn,
}));
vi.mock("nodemailer", () => ({
  createTransport: () => ({
    sendMail: async (message: { to: string; subject: string; text: string }) => {
      hoisted.sent.push(message);
    },
  }),
}));
vi.mock("@/lib/app-settings.server", () => ({
  getAppSettings: () => ({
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
  }),
}));
vi.mock("@/lib/codegen", () => ({ generateBotFiles: () => ({ "bot.py": "# bot" }) }));
vi.mock("@/lib/codegen/shared", () => ({ envValue: (v: string) => v, secretEnvLines: () => [] }));
vi.mock("@/lib/media.server", () => ({ mediaAssetsForFlow: async () => ({ files: {} }) }));
vi.mock("@/lib/secure-fs.server", () => ({ writeFileSecure: vi.fn() }));
vi.mock("@/lib/logger", () => ({ createLogger: () => hoisted.log }));

const originalCwd = process.cwd();
const workDir = mkdtempSync(path.join(tmpdir(), "ac-notify-settings-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(workDir, "app.db");
delete process.env["SMTP_URL"];
process.env["SMTP_HOST"] = "smtp.test.invalid";
process.env["MAIL_FROM"] = "AnyConstructor <no-reply@test.invalid>";
process.env["APP_BASE_URL"] = "https://app.test";

mkdirSync(path.join(workDir, "data", "hosting", "venv"), { recursive: true });
writeFileSync(path.join(workDir, "data", "hosting", "venv", ".deps-ok"), "ok");
process.chdir(workDir);

const db = await import("@/lib/db.server");
const hosting = await import("@/lib/hosting.server");

class FakeChild extends EventEmitter {
  pid = 9000;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill() {
    return true;
  }
}

const children: FakeChild[] = [];

function fakeSpawn(command: string): FakeChild {
  if (command === "taskkill" || command === "tasklist") {
    const helper = new FakeChild();
    setTimeout(() => helper.emit("exit", 0), 0);
    return helper;
  }
  const child = new FakeChild();
  children.push(child);
  return child;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 600));
}

const FLOW = { commands: [], init: [], layout: {}, standaloneBlocks: [] } as never;

async function crashBot(botId: string, userId: string) {
  await hosting.startHosting({
    botId,
    userId,
    botName: "Helper",
    platform: "telegram",
    flow: FLOW,
    tokenName: "BOT_TOKEN",
    token: "123456789:abcdefghij",
    secretValues: {},
    restartAttempts: 5,
  });
  await settle();
  const child = children.at(-1)!;
  child.emit("spawn");
  await settle();
  child.emit("exit", 1, null);
  await settle();
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.sent.length = 0;
  children.length = 0;
  hoisted.spawn.mockImplementation((command: string) => fakeSpawn(command));
});

afterAll(() => {
  process.chdir(originalCwd);
  try {
    rmSync(workDir, { recursive: true, force: true });
  } catch {
    // Windows keeps the SQLite WAL files locked while the module handle is open.
  }
});

let userCounter = 0;

describe("bot crash email settings", () => {
  it("sends the crash email with a link to the notification settings", async () => {
    const user = db.createUser(`crash-on-${++userCounter}@test.local`, "secret123", "Owner", "en");
    const bot = db.createBot(user.id, "Helper", "telegram");
    await crashBot(bot.id, user.id);

    const sent = hoisted.sent.filter((m) => m.to === user.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("https://app.test/account#notifications");
    const inApp = db.listMails(user.id).find((m) => m.kind === "hosting");
    expect(inApp?.body).toContain("/account#notifications");
    await hosting.removeHosting(bot.id);
  });

  it("does not email the owner after notifications are turned off", async () => {
    const user = db.createUser(`crash-off-${++userCounter}@test.local`, "secret123", "Owner", "en");
    db.updateUserBotDownEmail(user.id, false);
    const bot = db.createBot(user.id, "Helper", "telegram");
    await crashBot(bot.id, user.id);

    expect(hoisted.sent.filter((m) => m.to === user.email)).toHaveLength(0);
    // The in-app mailbox still gets the alert and its settings link.
    const inApp = db.listMails(user.id).find((m) => m.kind === "hosting");
    expect(inApp?.body).toContain("/account#notifications");
    await hosting.removeHosting(bot.id);
  });
});
