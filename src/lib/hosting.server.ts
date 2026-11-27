/**
 * Node-only bot hosting manager.
 *
 * The builder already emits a complete Python project; "hosting" writes that
 * project into data/hosting/bots/<botId>, makes sure a shared virtualenv with
 * the runtime dependencies exists, and runs `bot.py` as a child process.
 *
 * SQLite is the source of truth for the desired state (`desired_running`) and
 * for logs; the live ChildProcess handles stay in this module's memory. On
 * startup `reconcileHosting()` kills orphaned processes and brings back the
 * bots the user had running. Unexpected exits are retried with exponential
 * backoff, and a watchdog enforces a per-bot RSS/CPU ceiling.
 *
 * Never import this module statically from client code.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  type WriteStream,
} from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { generateBotFiles } from "./codegen";
import { envValue, secretEnvLines } from "./codegen/shared";
import { flowSecretRefs, parseFlow, type Flow, type Platform } from "./flow";
import {
  defaultResourceLimits,
  hostingTokenCandidates,
  hostingTokenName,
  MAX_RESTART_ATTEMPTS,
  restartDelayMs,
  type HostingResourceLimits,
  type HostingRuntimeState,
  type HostingStatus,
} from "./hosting";
import { hostedBotLimit } from "./plans";

const DATA_DIR = path.resolve(process.cwd(), "data", "hosting");
const BOTS_DIR = path.join(DATA_DIR, "bots");
const VENV_DIR = path.join(DATA_DIR, "venv");
const DEPS_MARKER = path.join(VENV_DIR, ".deps-ok");
const LOG_TAIL_CHARS = 8000;
/** How often the resource watchdog samples a running bot. */
const RESOURCE_POLL_MS = positiveInt(process.env["HOSTING_RESOURCE_POLL_MS"], 15_000);
/** A bot that stays up this long resets its crash-restart counter. */
const STABLE_RESET_MS = positiveInt(process.env["HOSTING_STABLE_MS"], 60_000);
/** Pending log lines are written to SQLite at most this often. */
const LOG_FLUSH_MS = 400;
const LOG_FLUSH_LINES = 200;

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
  /** Everything needed to relaunch after a crash without touching the DB. */
  opts: StartOptions;
  limits: HostingResourceLimits;
  /** Id shared by the log lines of one launch. */
  runId: string;
  child: ChildProcess | null;
  stream: WriteStream | null;
  status: HostingStatus;
  pid: number | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
  logPath: string;
  logTail: string;
  /** Partial trailing line waiting for its newline. */
  logPartial: string;
  /** Complete lines waiting for the next SQLite flush. */
  logPending: string[];
  logTimer: NodeJS.Timeout | null;
  logFlushes: number;
  /** Set when the user asked to stop, so the exit handler does not restart. */
  stopping: boolean;
  /** True while the user wants this bot running (survives a server restart). */
  desiredRunning: boolean;
  /** Set when the watchdog killed the bot; suppresses auto-restart and alerts once. */
  killReason: string | null;
  /** Set once the crash notification went out, so one failure never sends two alerts. */
  notifiedDown: boolean;
  /** Consecutive crash restarts; persisted so a crash loop cannot survive a reboot. */
  restartAttempts: number;
  restartTimer: NodeJS.Timeout | null;
  stableTimer: NodeJS.Timeout | null;
  watchdogTimer: NodeJS.Timeout | null;
  /** Previous CPU-seconds sample for computing a sustained CPU percentage. */
  cpuSample: { cpuSeconds: number; at: number } | null;
};

const managed = new Map<string, ManagedBot>();
let venvSetup: Promise<void> | null = null;
let reconcilePromise: Promise<void> | null = null;

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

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

/**
 * Per-bot resource ceilings. A global env override wins; otherwise each
 * platform gets its own defaults (Discord bots need more than Telegram).
 */
function resourceLimitsFor(platform: Platform): HostingResourceLimits {
  const defaults = defaultResourceLimits(platform);
  return {
    memoryMb: positiveInt(process.env["HOSTING_MEMORY_LIMIT_MB"], defaults.memoryMb),
    cpuPercent: positiveInt(process.env["HOSTING_CPU_LIMIT_PERCENT"], defaults.cpuPercent),
  };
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

function appBaseUrlSafe(): string {
  return (process.env["APP_BASE_URL"] ?? "").trim().replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// Logs: every line goes to the per-bot file (compatibility) and to SQLite
// ---------------------------------------------------------------------------

function scheduleLogFlush(entry: ManagedBot, botId: string): void {
  if (entry.logTimer) return;
  entry.logTimer = setTimeout(() => {
    entry.logTimer = null;
    void flushLogs(entry, botId);
  }, LOG_FLUSH_MS);
  entry.logTimer.unref?.();
}

async function flushLogs(entry: ManagedBot, botId: string): Promise<void> {
  if (entry.logTimer) {
    clearTimeout(entry.logTimer);
    entry.logTimer = null;
  }
  if (entry.logPending.length === 0) return;
  const lines = entry.logPending;
  entry.logPending = [];
  try {
    const db = await import("./db.server");
    db.appendBotHostingLogs(botId, entry.runId, lines);
    // Pruning on every flush would be a DELETE every ~400 ms; the file/log
    // table only needs a bounded history, so do it periodically instead.
    entry.logFlushes++;
    // Also prune on the first flush of a run, so many short runs cannot pile up.
    if (entry.logFlushes === 1 || entry.logFlushes % 25 === 0) db.pruneBotHostingLogs(botId);
  } catch (err) {
    console.error("Failed to persist hosting log", err);
  }
}

/** Appends text to the tail and queues complete lines for SQLite. */
function writeLog(entry: ManagedBot, botId: string, chunk: string): void {
  entry.stream?.write(chunk);
  entry.logTail = (entry.logTail + chunk).slice(-LOG_TAIL_CHARS);
  entry.logPartial += chunk;
  if (entry.logPartial.length > 64_000) entry.logPartial = entry.logPartial.slice(-64_000);
  const parts = entry.logPartial.split(/\r?\n/);
  entry.logPartial = parts.pop() ?? "";
  if (parts.length === 0) return;
  entry.logPending.push(...parts);
  if (entry.logPending.length >= LOG_FLUSH_LINES) void flushLogs(entry, botId);
  else scheduleLogFlush(entry, botId);
}

/** Flushes the unterminated last line (process ended mid-line) and closes the file. */
async function finalizeLogs(entry: ManagedBot, botId: string): Promise<void> {
  if (entry.logPartial) {
    entry.logPending.push(entry.logPartial);
    entry.logPartial = "";
  }
  await flushLogs(entry, botId);
  const stream = entry.stream;
  entry.stream = null;
  if (stream) {
    await new Promise<void>((resolve) => stream.end(resolve));
  }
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
      desired_running: entry.desiredRunning ? 1 : 0,
      restart_attempts: entry.restartAttempts,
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

// ---------------------------------------------------------------------------
// Resource watchdog
// ---------------------------------------------------------------------------

type ProcessSample = {
  rssMb: number;
  /** Total CPU seconds, or null when the platform cannot report it. */
  cpuSeconds: number | null;
};

function parsePsTime(raw: string | undefined): number | null {
  if (!raw) return null;
  const parts = raw.split(":").map((p) => Number.parseFloat(p));
  if (parts.some((p) => !Number.isFinite(p))) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function runCapture(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.once("error", () => resolve(null));
    child.once("exit", (code) => resolve(code === 0 ? out : null));
  });
}

/** Reads RSS and CPU time for one process without native dependencies. */
async function sampleProcess(pid: number): Promise<ProcessSample | null> {
  try {
    if (process.platform === "linux") {
      const [status, stat] = await Promise.all([
        readFile(`/proc/${pid}/status`, "utf8"),
        readFile(`/proc/${pid}/stat`, "utf8"),
      ]);
      const rssKb = Number(/^VmRSS:\s+(\d+)\s+kB/m.exec(status)?.[1] ?? 0);
      // Fields after "(comm)": state is [0]; utime/stime are [11]/[12].
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const ticks = Number(fields[11]) + Number(fields[12]);
      return {
        rssMb: rssKb / 1024,
        cpuSeconds: Number.isFinite(ticks) ? ticks / 100 : null,
      };
    }
    if (process.platform === "darwin") {
      const out = await runCapture("ps", ["-o", "rss=,time=", "-p", String(pid)]);
      const [rss, time] = out?.trim().split(/\s+/) ?? [];
      if (!rss) return null;
      return { rssMb: Number(rss) / 1024, cpuSeconds: parsePsTime(time) };
    }
    if (process.platform === "win32") {
      // tasklist reports memory only; CPU-time limits are POSIX-only for now.
      const out = await runCapture("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
      const fields = out?.match(/"[^"]*"/g)?.map((f) => f.slice(1, -1));
      const memKb = Number(fields?.[4]?.replace(/[^\d]/g, "") ?? 0);
      if (!memKb) return null;
      return { rssMb: memKb / 1024, cpuSeconds: null };
    }
  } catch {
    // Process vanished between the check and the read.
  }
  return null;
}

function stopWatchdog(entry: ManagedBot): void {
  if (entry.watchdogTimer) {
    clearInterval(entry.watchdogTimer);
    entry.watchdogTimer = null;
  }
  entry.cpuSample = null;
}

function startWatchdog(entry: ManagedBot, botId: string): void {
  stopWatchdog(entry);
  const timer = setInterval(() => {
    void checkResources(entry, botId);
  }, RESOURCE_POLL_MS);
  timer.unref?.();
  entry.watchdogTimer = timer;
}

async function checkResources(entry: ManagedBot, botId: string): Promise<void> {
  const pid = entry.child?.pid;
  if (!pid || entry.stopping || entry.killReason) return;
  const sample = await sampleProcess(pid);
  // The bot may have been stopped/restarted while the sample was in flight.
  if (!sample || managed.get(botId) !== entry || entry.child?.pid !== pid) return;

  if (sample.rssMb > entry.limits.memoryMb) {
    enforceLimit(
      entry,
      botId,
      `Memory limit exceeded: ${sample.rssMb.toFixed(0)} MiB used, ${entry.limits.memoryMb} MiB allowed.`,
    );
    return;
  }

  if (sample.cpuSeconds !== null) {
    const prev = entry.cpuSample;
    entry.cpuSample = { cpuSeconds: sample.cpuSeconds, at: Date.now() };
    if (prev) {
      const seconds = (Date.now() - prev.at) / 1000;
      const cpuDelta = sample.cpuSeconds - prev.cpuSeconds;
      if (seconds > 0 && cpuDelta >= 0) {
        const percent = (cpuDelta / seconds) * 100;
        if (percent > entry.limits.cpuPercent) {
          enforceLimit(
            entry,
            botId,
            `CPU limit exceeded: ${percent.toFixed(0)}% for ${seconds.toFixed(0)}s, ${entry.limits.cpuPercent}% allowed.`,
          );
        }
      }
    }
  }
}

/** Kills an over-limit bot, reports it once, and leaves it stopped (no restart loop). */
function enforceLimit(entry: ManagedBot, botId: string, reason: string): void {
  if (entry.killReason) return;
  entry.killReason = reason;
  entry.lastError = reason;
  entry.status = "error";
  entry.desiredRunning = false;
  entry.restartAttempts = 0;
  writeLog(entry, botId, `\n[hosting] ${reason}\n`);
  void persist(entry, botId);
  void notifyBotDown(entry, botId, reason);
  const pid = entry.child?.pid;
  if (pid) void killTree(pid);
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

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
  /** Internal: resume after a server restart (keeps the log file, attempts). */
  resume?: boolean;
  /** Internal: consecutive crash restarts carried over from SQLite. */
  restartAttempts?: number;
};

function markStable(entry: ManagedBot, botId: string): void {
  if (entry.stableTimer) clearTimeout(entry.stableTimer);
  entry.stableTimer = setTimeout(() => {
    entry.stableTimer = null;
    if (entry.status !== "running") return;
    if (entry.restartAttempts === 0) return;
    entry.restartAttempts = 0;
    void persist(entry, botId);
  }, STABLE_RESET_MS);
  entry.stableTimer.unref?.();
}

function scheduleRestart(entry: ManagedBot, botId: string, reason: string): void {
  if (entry.stopping || entry.killReason || entry.restartTimer) return;
  if (!entry.desiredRunning) return;

  const attempt = entry.restartAttempts;
  if (attempt >= MAX_RESTART_ATTEMPTS) {
    entry.status = "error";
    entry.lastError = `${reason} (auto-restart gave up after ${attempt} attempts)`;
    entry.desiredRunning = false;
    entry.restartAttempts = 0;
    writeLog(entry, botId, `[hosting] Auto-restart gave up after ${attempt} attempts; stopping.\n`);
    void persist(entry, botId);
    void notifyBotDown(entry, botId, entry.lastError);
    return;
  }

  const delay = restartDelayMs(attempt);
  entry.restartAttempts = attempt + 1;
  entry.status = "starting";
  entry.lastError = reason;
  entry.stoppedAt = new Date().toISOString();
  writeLog(
    entry,
    botId,
    `[hosting] Crashed; restarting in ${Math.round(delay / 1000)}s ` +
      `(attempt ${attempt + 1}/${MAX_RESTART_ATTEMPTS})…\n`,
  );
  void persist(entry, botId);

  entry.restartTimer = setTimeout(() => {
    entry.restartTimer = null;
    if (managed.get(botId) !== entry || entry.stopping || entry.killReason) return;
    void launch(entry, entry.opts);
  }, delay);
  entry.restartTimer.unref?.();
}

async function launch(entry: ManagedBot, opts: StartOptions): Promise<void> {
  const botId = opts.botId;
  const stream: WriteStream = createWriteStream(entry.logPath, { flags: "a" });
  entry.stream = stream;
  entry.runId = randomUUID();
  entry.logPartial = "";
  const write = (chunk: string) => writeLog(entry, botId, chunk);
  write(`\n[${new Date().toISOString()}] Starting ${opts.platform} bot "${opts.botName}"\n`);

  const isCurrent = () => managed.get(botId) === entry;

  try {
    await ensureVenv(write);
    if (entry.stopping || !isCurrent()) {
      await finalizeLogs(entry, botId);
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
      entry.startedAt = new Date().toISOString();
      entry.stoppedAt = null;
      entry.lastError = null;
      entry.notifiedDown = false;
      void persist(entry, botId);
      startWatchdog(entry, botId);
      markStable(entry, botId);
    });

    child.once("error", (err) => {
      if (!isCurrent()) return;
      entry.child = null;
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      entry.lastError = err.message;
      stopWatchdog(entry);
      write(`[hosting] Failed to start Python: ${err.message}\n`);
      void finalizeLogs(entry, botId);
      if (entry.stopping || entry.killReason) {
        entry.status = entry.killReason ? "error" : "stopped";
        void persist(entry, botId);
        return;
      }
      entry.status = "error";
      void persist(entry, botId);
      scheduleRestart(entry, botId, err.message);
    });

    child.once("exit", (code, signal) => {
      if (!isCurrent()) return;
      entry.child = null;
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      stopWatchdog(entry);
      if (entry.stableTimer) {
        clearTimeout(entry.stableTimer);
        entry.stableTimer = null;
      }
      if (!entry.stopping) {
        if (entry.killReason) {
          entry.status = "error";
          entry.lastError = entry.killReason;
        } else if (code === 0) {
          entry.status = "stopped";
          entry.desiredRunning = false;
        } else {
          entry.status = "error";
          const tail = entry.logTail.trim().split(/\r?\n/).slice(-8).join("\n");
          entry.lastError =
            tail || `Process exited with code ${code ?? "?"}${signal ? ` (${signal})` : ""}.`;
        }
      }
      write(`[hosting] Process stopped (code ${code ?? "?"}).\n`);
      void finalizeLogs(entry, botId);
      void persist(entry, botId);
      if (entry.stopping || entry.killReason) return;
      if (entry.status === "error" && (code !== 0 || signal)) {
        scheduleRestart(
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
      await finalizeLogs(entry, botId);
      void persist(entry, botId);
      if (!entry.stopping && !entry.killReason) {
        scheduleRestart(entry, botId, entry.lastError ?? message);
      }
    } else {
      await finalizeLogs(entry, botId);
    }
  }
}

function clearTimers(entry: ManagedBot): void {
  stopWatchdog(entry);
  if (entry.restartTimer) {
    clearTimeout(entry.restartTimer);
    entry.restartTimer = null;
  }
  if (entry.stableTimer) {
    clearTimeout(entry.stableTimer);
    entry.stableTimer = null;
  }
  if (entry.logTimer) {
    clearTimeout(entry.logTimer);
    entry.logTimer = null;
  }
}

export async function startHosting(opts: StartOptions): Promise<void> {
  const existing = managed.get(opts.botId);
  if (existing) await stopHosting(opts.botId);

  writeProject(opts);
  if (!opts.resume) writeFileSync(logPathOf(opts.botId), "", "utf8");

  const now = new Date().toISOString();
  const entry: ManagedBot = {
    userId: opts.userId,
    botName: opts.botName,
    versionId: opts.versionId ?? null,
    opts,
    limits: resourceLimitsFor(opts.platform),
    runId: randomUUID(),
    child: null,
    stream: null,
    status: "starting",
    pid: null,
    startedAt: now,
    stoppedAt: null,
    lastError: null,
    logPath: logPathOf(opts.botId),
    logTail: "",
    logPartial: "",
    logPending: [],
    logTimer: null,
    logFlushes: 0,
    stopping: false,
    desiredRunning: true,
    killReason: null,
    notifiedDown: false,
    restartAttempts: opts.restartAttempts ?? 0,
    restartTimer: null,
    stableTimer: null,
    watchdogTimer: null,
    cpuSample: null,
  };
  managed.set(opts.botId, entry);
  await persist(entry, opts.botId);
  void launch(entry, opts);
}

function isProcessAlive(pid: number): boolean {
  try {
    // Signal 0 only probes for existence; it never terminates the process.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const KILL_GRACE_MS = 300;
const KILL_POLL_MS = 50;
const KILL_WAIT_MS = 200;

/**
 * Terminates a hosted-bot process tree. POSIX gets SIGTERM, then — because a
 * Python bot may ignore or delay SIGTERM — SIGKILL once the grace period runs
 * out, so stop/watchdog never leaves the bot running after we reported it dead.
 */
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
      resolve();
      return;
    }
    const deadline = Date.now() + KILL_GRACE_MS;
    const timer = setInterval(() => {
      if (!isProcessAlive(pid)) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (Date.now() < deadline) return;
      clearInterval(timer);
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Exited between the probe and the kill.
      }
      // Give the kernel a moment to reap it before the caller starts a replacement.
      setTimeout(resolve, KILL_WAIT_MS);
    }, KILL_POLL_MS);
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
          desired_running: 0,
          restart_attempts: 0,
          updated_at: now,
        });
      }
    } catch (err) {
      console.error("Failed to clear hosting state", err);
    }
    return;
  }

  entry.stopping = true;
  entry.desiredRunning = false;
  entry.restartAttempts = 0;
  entry.status = "stopped";
  entry.pid = null;
  entry.stoppedAt = now;
  clearTimers(entry);
  const stream = entry.stream;
  const child = entry.child;
  entry.child = null;
  if (child?.pid) await killTree(child.pid);
  await finalizeLogs(entry, botId);
  if (stream && entry.stream === stream) entry.stream = null;
  await persist(entry, botId);
}

/** Removes the bot's working directory, logs and its hosting row (used when deleting a bot). */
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
    db.deleteBotHostingLogs(botId);
    db.deleteBotHosting(botId);
  } catch (err) {
    console.error("Failed to delete hosting row", err);
  }
}

/** Running/starting bots of one user; `excludeBotId` lets a restart skip itself. */
export function countRunningForUser(userId: string, excludeBotId?: string): number {
  let count = 0;
  for (const [botId, entry] of managed) {
    if (botId === excludeBotId) continue;
    if (entry.userId === userId && (entry.status === "starting" || entry.status === "running")) {
      count++;
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// Startup reconcile
// ---------------------------------------------------------------------------

/** True when the PID still belongs to a hosted bot left over from a previous server. */
async function isOrphanedBot(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "linux") {
    const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
    return cmdline.includes("bot.py");
  }
  if (process.platform === "darwin") {
    const out = await runCapture("ps", ["-o", "command=", "-p", String(pid)]);
    return !!out?.includes("bot.py");
  }
  if (process.platform === "win32") {
    // tasklist cannot show the command line, so require a python image before
    // killing: a recycled PID must never take an unrelated process down.
    const out = await runCapture("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
    return !!out && /python/i.test(out);
  }
  return false;
}

function resolveStoredToken(
  db: typeof import("./db.server"),
  botId: string,
  platform: Platform,
): string | null {
  const candidates = hostingTokenCandidates(platform);
  const stored = db.getBotSecretValues(botId, candidates);
  for (const name of candidates) {
    const value = stored[name]?.trim();
    if (value) return value;
  }
  for (const name of candidates) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

/**
 * Runs once per server process from src/server.ts. Kills child processes that
 * survived a crash of the previous server and resumes every bot the user had
 * running, rebuilding its launch options from SQLite.
 */
export function reconcileHosting(): Promise<void> {
  reconcilePromise ??= reconcileOnce().catch((err) => {
    console.error("Failed to reconcile bot hosting", err);
    // Allow a later attempt (e.g. DB was locked during startup).
    reconcilePromise = null;
  });
  return reconcilePromise;
}

async function reconcileOnce(): Promise<void> {
  const db = await import("./db.server");
  const rows = db.listBotHostings();
  if (rows.length === 0) return;

  const now = new Date().toISOString();

  // 1. Any process left behind by the previous server must die before we
  //    start a replacement, otherwise two pollers fight over one token.
  for (const row of rows) {
    if (!row.pid) continue;
    if (row.status !== "running" && row.status !== "starting" && !row.desired_running) continue;
    if (await isOrphanedBot(row.pid)) {
      console.log(`[hosting] Killing orphaned bot process ${row.pid} (${row.bot_id})`);
      await killTree(row.pid);
    }
  }

  const runningByUser = new Map<string, number>();

  // 2. Bring back the bots whose desired state is "running".
  for (const row of rows) {
    if (!row.desired_running) {
      if (row.status === "running" || row.status === "starting") {
        db.saveBotHosting({
          ...row,
          status: "stopped",
          pid: null,
          stopped_at: now,
          last_error: null,
          updated_at: now,
        });
      }
      continue;
    }

    const fail = (reason: string) => {
      console.error(`[hosting] Cannot resume ${row.bot_id}: ${reason}`);
      db.saveBotHosting({
        ...row,
        status: "error",
        pid: null,
        stopped_at: now,
        last_error: reason,
        desired_running: 0,
        restart_attempts: 0,
        updated_at: now,
      });
    };

    if (row.restart_attempts >= MAX_RESTART_ATTEMPTS) {
      fail("Auto-restart gave up before the server restart; start the bot manually.");
      continue;
    }

    const bot = db.getBot(row.user_id, row.bot_id);
    if (!bot) {
      fail("The bot no longer exists or the owner lost access.");
      continue;
    }
    const limit = hostedBotLimit(db.getUserById(row.user_id)?.plan);
    if ((runningByUser.get(row.user_id) ?? 0) >= limit) {
      fail(`Hosting limit reached (${limit} bots per user).`);
      continue;
    }

    const platform: Platform = bot.platform === "discord" ? "discord" : "telegram";
    const token = resolveStoredToken(db, bot.id, platform);
    if (!token) {
      fail(`No ${hostingTokenName(platform)} token stored; start the bot manually.`);
      continue;
    }

    let flow: Flow;
    let versionId: string | null = null;
    try {
      if (row.version_id) {
        const version = db.getBotVersion(bot.id, row.version_id);
        if (!version) throw new Error("the hosted version was deleted");
        flow = parseFlow(version.flow);
        versionId = version.id;
      } else {
        flow = parseFlow(bot.flow);
      }
    } catch (err) {
      fail(`Stored flow is invalid: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    const secretRefs = flowSecretRefs(flow);
    const secretValues = db.getBotSecretValues(bot.id, secretRefs);
    for (const ref of secretRefs) {
      if (!secretValues[ref] && process.env[ref]?.trim()) {
        secretValues[ref] = process.env[ref]!.trim();
      }
    }

    try {
      await startHosting({
        botId: bot.id,
        userId: row.user_id,
        botName: bot.name,
        platform,
        flow,
        tokenName: hostingTokenName(platform),
        token,
        secretValues,
        versionId,
        resume: true,
        restartAttempts: row.restart_attempts,
      });
      runningByUser.set(row.user_id, (runningByUser.get(row.user_id) ?? 0) + 1);
      console.log(`[hosting] Resumed bot ${bot.id} (${bot.name}) after server restart`);
    } catch (err) {
      fail(`Failed to resume: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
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

/** Last lines of the current/last run, read from SQLite (file fallback). */
export async function readHostingLog(botId: string): Promise<string> {
  const entry = managed.get(botId);
  if (entry) await flushLogs(entry, botId);
  // The unterminated last line is not in SQLite yet; keep it visible as well.
  const partial = entry?.logPartial ?? "";
  try {
    const db = await import("./db.server");
    const fromDb = db.readBotHostingLogTail(botId, LOG_TAIL_CHARS);
    if (fromDb || partial) {
      const combined = fromDb && partial ? `${fromDb}\n${partial}` : fromDb || partial;
      return combined.slice(-LOG_TAIL_CHARS).trim();
    }
  } catch (err) {
    console.error("Failed to read hosting logs", err);
  }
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
