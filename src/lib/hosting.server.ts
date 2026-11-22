/**
 * Node-only bot hosting manager.
 *
 * The builder already emits a complete Python project; "hosting" writes that
 * project into data/hosting/bots/<botId>, makes sure a shared virtualenv with
 * the runtime dependencies exists, and runs `bot.py` as a child process. The
 * live status is kept in memory and mirrored into SQLite so the editor can show
 * it after a reload. Never import this module statically from client code.
 */
import { spawn, type ChildProcess } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  type WriteStream,
} from "node:fs";
import path from "node:path";

import { generateBotFiles } from "./codegen";
import { envValue, secretEnvLines } from "./codegen/shared";
import { flowSecretRefs, type Flow, type Platform } from "./flow";
import type { HostingRuntimeState, HostingStatus } from "./hosting";

const DATA_DIR = path.resolve(process.cwd(), "data", "hosting");
const BOTS_DIR = path.join(DATA_DIR, "bots");
const VENV_DIR = path.join(DATA_DIR, "venv");
const DEPS_MARKER = path.join(VENV_DIR, ".deps-ok");
const LOG_TAIL_CHARS = 8000;

/** Dependencies shared by every hosted bot (installed once into the venv). */
const RUNTIME_DEPS = [
  "aiogram>=3.31,<4",
  "discord.py>=2.3,<3",
  "python-dotenv>=1.0",
  "aiohttp>=3.10",
];

type ManagedBot = {
  userId: string;
  botName: string;
  /** Snapshot being hosted; null = the live (current) flow. */
  versionId: string | null;
  child: ChildProcess | null;
  status: HostingStatus;
  pid: number | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
  logPath: string;
  logTail: string;
  /** Set when the user asked to stop, so the exit handler does not report an error. */
  stopping: boolean;
  /** Set once the crash notification went out, so one failure never sends two alerts. */
  notifiedDown: boolean;
};

const managed = new Map<string, ManagedBot>();
let venvSetup: Promise<void> | null = null;

function botDir(botId: string): string {
  return path.join(BOTS_DIR, botId);
}

function logPathOf(botId: string): string {
  return path.join(botDir(botId), "hosting.log");
}

function basePython(): string {
  const configured = process.env["ANYCONSTRUCTOR_PYTHON"]?.trim();
  if (configured) return configured;
  return process.platform === "win32" ? "python" : "python3";
}

function venvPython(): string {
  return process.platform === "win32"
    ? path.join(VENV_DIR, "Scripts", "python.exe")
    : path.join(VENV_DIR, "bin", "python");
}

/** Minimal environment: server secrets (API keys, encryption key…) never leak into user bots. */
function childEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const passthrough = [
    "PATH",
    "Path",
    "SYSTEMROOT",
    "SystemRoot",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "LANG",
    "LC_ALL",
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const key of passthrough) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  env["PYTHONUNBUFFERED"] = "1";
  env["PYTHONIOENCODING"] = "utf-8";
  return { ...env, ...extra };
}

function appendTail(entry: ManagedBot, chunk: string): void {
  entry.logTail = (entry.logTail + chunk).slice(-LOG_TAIL_CHARS);
}

function appBaseUrlSafe(): string {
  return (process.env["APP_BASE_URL"] ?? "").trim().replace(/\/+$/, "");
}

/**
 * Tells the bot owner (in-app mailbox and real email) that the hosted process
 * stopped with an error. Best-effort: a mail failure must not break hosting.
 */
async function notifyBotDown(entry: ManagedBot, botId: string, reason: string): Promise<void> {
  if (entry.notifiedDown) return;
  entry.notifiedDown = true;
  try {
    const db = await import("./db.server");
    const user = db.getUserById(entry.userId);
    if (!user) return;
    const { storedContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(storedContentLocale(db.getUserLocale(user.id)));
    const path = `/bots/${botId}`;
    const detail = reason.trim().slice(-1200) || "—";
    const subject = mails.botDownSubject(entry.botName);
    db.createMail(
      entry.userId,
      subject,
      mails.botDownBody(entry.botName, detail, path),
      "hosting",
      JSON.stringify({ botId }),
    );
    const { sendEmail } = await import("./email.server");
    await sendEmail({
      to: user.email,
      subject,
      text: mails.botDownBody(entry.botName, detail, `${appBaseUrlSafe()}${path}`),
    });
  } catch (err) {
    console.error("Failed to notify the owner about a stopped bot", err);
  }
}

function emptyState(): HostingRuntimeState {
  return {
    status: "stopped",
    pid: null,
    startedAt: null,
    stoppedAt: null,
    lastError: null,
    versionId: null,
  };
}

async function persist(entry: ManagedBot, botId: string): Promise<void> {
  try {
    const db = await import("./db.server");
    db.saveBotHosting({
      bot_id: botId,
      user_id: entry.userId,
      status: entry.status,
      pid: entry.pid,
      started_at: entry.startedAt,
      stopped_at: entry.stoppedAt,
      last_error: entry.lastError,
      version_id: entry.versionId,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Failed to persist hosting state", err);
  }
}

/** Runs a command, streaming its output into the bot log; rejects on a non-zero exit. */
function runCommand(
  command: string,
  args: string[],
  write: (chunk: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        cwd: DATA_DIR,
        env: childEnv({}),
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      reject(err);
      return;
    }
    child.stdout?.on("data", (chunk: Buffer) => write(chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => write(chunk.toString()));
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code ?? "?"}`));
    });
  });
}

/** Creates the shared venv and installs the runtime deps once per data directory. */
function ensureVenv(write: (chunk: string) => void): Promise<void> {
  if (existsSync(DEPS_MARKER)) return Promise.resolve();
  venvSetup ??= (async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    if (!existsSync(venvPython())) {
      write(`[hosting] Creating Python virtualenv in ${VENV_DIR}…\n`);
      await runCommand(basePython(), ["-m", "venv", VENV_DIR], write);
    }
    write("[hosting] Installing bot runtime dependencies (first start only)…\n");
    await runCommand(
      venvPython(),
      ["-m", "pip", "install", "--disable-pip-version-check", ...RUNTIME_DEPS],
      write,
    );
    writeFileSync(DEPS_MARKER, new Date().toISOString(), "utf8");
  })().catch((err: unknown) => {
    // Allow a later attempt (e.g. after fixing the Python installation).
    venvSetup = null;
    throw err;
  });
  return venvSetup;
}

/** Writes the generated project and a .env containing the token plus referenced secrets. */
function writeProject(opts: StartOptions): void {
  const dir = botDir(opts.botId);
  mkdirSync(dir, { recursive: true });
  const files = generateBotFiles(opts.botName, opts.flow, "single", opts.platform, {
    secretValues: opts.secretValues,
  });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content, "utf8");
  }
  const envLines = [`${opts.tokenName}=${envValue(opts.token)}`];
  envLines.push(...secretEnvLines(flowSecretRefs(opts.flow), opts.secretValues));
  writeFileSync(path.join(dir, ".env"), `${envLines.join("\n")}\n`, "utf8");
}

export type StartOptions = {
  botId: string;
  userId: string;
  botName: string;
  platform: Platform;
  flow: Flow;
  tokenName: string;
  token: string;
  secretValues: Record<string, string>;
  /** Saved snapshot being hosted; null/undefined = the live (current) flow. */
  versionId?: string | null;
};

async function launch(entry: ManagedBot, opts: StartOptions): Promise<void> {
  const botId = opts.botId;
  const stream: WriteStream = createWriteStream(entry.logPath, { flags: "a" });
  const write = (chunk: string) => {
    stream.write(chunk);
    appendTail(entry, chunk);
  };
  write(`\n[${new Date().toISOString()}] Starting ${opts.platform} bot "${opts.botName}"\n`);

  const isCurrent = () => managed.get(botId) === entry;

  try {
    await ensureVenv(write);
    if (entry.stopping || !isCurrent()) {
      stream.end();
      return;
    }

    const child = spawn(venvPython(), [path.join(botDir(botId), "bot.py")], {
      cwd: botDir(botId),
      env: childEnv({
        [opts.tokenName]: opts.token,
        ...opts.secretValues,
      }),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    entry.child = child;
    child.stdout?.on("data", (chunk: Buffer) => write(chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => write(chunk.toString()));

    child.once("spawn", () => {
      if (!isCurrent()) return;
      entry.status = "running";
      entry.pid = child.pid ?? null;
      void persist(entry, botId);
    });

    child.once("error", (err) => {
      if (!isCurrent()) return;
      entry.child = null;
      entry.status = "error";
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      entry.lastError = err.message;
      write(`[hosting] Failed to start Python: ${err.message}\n`);
      void persist(entry, botId);
      void notifyBotDown(entry, botId, err.message);
    });

    child.once("exit", (code, signal) => {
      if (!isCurrent()) return;
      entry.child = null;
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      if (!entry.stopping) {
        if (code === 0) {
          entry.status = "stopped";
        } else {
          entry.status = "error";
          const tail = entry.logTail.trim().split(/\r?\n/).slice(-8).join("\n");
          entry.lastError =
            tail || `Process exited with code ${code ?? "?"}${signal ? ` (${signal})` : ""}.`;
        }
      }
      write(`[hosting] Process stopped (code ${code ?? "?"}).\n`);
      stream.end();
      void persist(entry, botId);
      if (!entry.stopping && entry.status === "error") {
        void notifyBotDown(
          entry,
          botId,
          entry.lastError ?? `Process exited with code ${code ?? "?"}.`,
        );
      }
    });
  } catch (err) {
    if (isCurrent()) {
      entry.status = "error";
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      const message = err instanceof Error ? err.message : String(err);
      const tail = entry.logTail.trim().split(/\r?\n/).slice(-8).join("\n");
      entry.lastError = tail || message;
      write(`[hosting] ${message}\n`);
      void persist(entry, botId);
      void notifyBotDown(entry, botId, entry.lastError ?? message);
    }
    stream.end();
  }
}

export async function startHosting(opts: StartOptions): Promise<void> {
  const existing = managed.get(opts.botId);
  if (existing) await stopHosting(opts.botId);

  writeProject(opts);
  writeFileSync(logPathOf(opts.botId), "", "utf8");

  const entry: ManagedBot = {
    userId: opts.userId,
    botName: opts.botName,
    versionId: opts.versionId ?? null,
    child: null,
    status: "starting",
    pid: null,
    startedAt: new Date().toISOString(),
    stoppedAt: null,
    lastError: null,
    logPath: logPathOf(opts.botId),
    logTail: "",
    stopping: false,
    notifiedDown: false,
  };
  managed.set(opts.botId, entry);
  await persist(entry, opts.botId);
  void launch(entry, opts);
}

function killTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.once("exit", () => resolve());
      killer.once("error", () => resolve());
      return;
    }
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Already gone.
    }
    setTimeout(resolve, 300);
  });
}

export async function stopHosting(botId: string): Promise<void> {
  const entry = managed.get(botId);
  const now = new Date().toISOString();
  if (!entry) {
    // No live process: clear a stale "running" row left by a server restart.
    try {
      const db = await import("./db.server");
      const record = db.getBotHosting(botId);
      if (record) {
        db.saveBotHosting({
          ...record,
          status: "stopped",
          pid: null,
          stopped_at: now,
          last_error: null,
          updated_at: now,
        });
      }
    } catch (err) {
      console.error("Failed to clear hosting state", err);
    }
    return;
  }

  entry.stopping = true;
  entry.status = "stopped";
  entry.pid = null;
  entry.stoppedAt = now;
  const child = entry.child;
  entry.child = null;
  if (child?.pid) await killTree(child.pid);
  await persist(entry, botId);
}

/** Removes the bot's working directory and its hosting row (used when deleting a bot). */
export async function removeHosting(botId: string): Promise<void> {
  await stopHosting(botId);
  managed.delete(botId);
  try {
    rmSync(botDir(botId), { recursive: true, force: true });
  } catch (err) {
    console.error("Failed to remove hosting directory", err);
  }
  try {
    const db = await import("./db.server");
    db.deleteBotHosting(botId);
  } catch (err) {
    console.error("Failed to delete hosting row", err);
  }
}

export function countRunningForUser(userId: string): number {
  let count = 0;
  for (const entry of managed.values()) {
    if (entry.userId === userId && (entry.status === "starting" || entry.status === "running")) {
      count++;
    }
  }
  return count;
}

/** Live state, falling back to the persisted row after a server restart. */
export async function readHostingState(botId: string): Promise<HostingRuntimeState> {
  const entry = managed.get(botId);
  if (entry) {
    return {
      status: entry.status,
      pid: entry.pid,
      startedAt: entry.startedAt,
      stoppedAt: entry.stoppedAt,
      lastError: entry.lastError,
      versionId: entry.versionId,
    };
  }

  try {
    const db = await import("./db.server");
    const record = db.getBotHosting(botId);
    if (!record) return emptyState();
    if (record.status === "running" || record.status === "starting") {
      // The child process cannot outlive this module's in-memory map, so a
      // persisted "running" row without a live entry is stale.
      const now = new Date().toISOString();
      db.saveBotHosting({
        ...record,
        status: "stopped",
        pid: null,
        stopped_at: now,
        last_error: null,
        updated_at: now,
      });
      return {
        status: "stopped",
        pid: null,
        startedAt: record.started_at,
        stoppedAt: now,
        lastError: null,
        versionId: record.version_id ?? null,
      };
    }
    return {
      status: record.status,
      pid: record.pid,
      startedAt: record.started_at,
      stoppedAt: record.stopped_at,
      lastError: record.last_error,
      versionId: record.version_id ?? null,
    };
  } catch (err) {
    console.error("Failed to read hosting state", err);
    return emptyState();
  }
}

/** Last lines of the current/last run, capped for the dialog. */
export function readHostingLog(botId: string): string {
  const entry = managed.get(botId);
  if (entry) return entry.logTail.trim();
  try {
    const file = logPathOf(botId);
    if (!existsSync(file)) return "";
    return readFileSync(file, "utf8").slice(-LOG_TAIL_CHARS).trim();
  } catch {
    return "";
  }
}

// Child processes are not killed automatically when Node exits; do it explicitly.
process.once("exit", () => {
  for (const entry of managed.values()) {
    if (!entry.child?.pid) continue;
    try {
      entry.child.kill();
    } catch {
      // Best effort.
    }
  }
});
