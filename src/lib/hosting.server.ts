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
import { randomUUID, timingSafeEqual } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  type WriteStream,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";

import { getAppSettings } from "./app-settings.server";
import { generateBotFiles } from "./codegen";
import { envValue, secretEnvLines } from "./codegen/shared";
import { flowSecretRefs, parseFlow, type Flow, type Platform } from "./flow";
import {
  defaultResourceLimits,
  hostingTokenCandidates,
  hostingTokenName,
  normalizeHostingMode,
  restartDelayMs,
  type HostingResourceLimits,
  type HostingRuntimeState,
  type HostingStatus,
} from "./hosting";
import { splitAnalyticsLines } from "./analytics-events";
import { createLogger } from "./logger";
import { writeFileSecure } from "./secure-fs.server";

const log = createLogger({ component: "hosting" });

const DATA_DIR = path.resolve(process.cwd(), "data", "hosting");
const BOTS_DIR = path.join(DATA_DIR, "bots");
const VENV_DIR = path.join(DATA_DIR, "venv");
const DEPS_MARKER = path.join(VENV_DIR, ".deps-ok");
const LOG_TAIL_CHARS = 8000;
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
  /** Lifetime restarts, shown in the owner/admin monitoring views. */
  restarts: number;
  restartTimer: NodeJS.Timeout | null;
  stableTimer: NodeJS.Timeout | null;
  watchdogTimer: NodeJS.Timeout | null;
  healthTimer: NodeJS.Timeout | null;
  /** Consecutive failed liveness probes and the latest probe result. */
  healthFailures: number;
  healthDown: boolean;
  healthOk: boolean | null;
  healthCheckedAt: string | null;
  healthError: string | null;
  /** Delivery mode and webhook address (Telegram only). */
  mode: "polling" | "webhook";
  webhookSecret: string | null;
  webhookPort: number | null;
  /** Public path Telegram posts updates to. */
  webhookPath: string | null;
  /** True while a log rotation is running, so writes skip the closed file. */
  rotatingLog: boolean;
  /** Previous CPU-seconds sample for computing a sustained CPU percentage. */
  cpuSample: { cpuSeconds: number; at: number } | null;
};

const managed = new Map<string, ManagedBot>();
let venvSetup: Promise<void> | null = null;
let reconcilePromise: Promise<void> | null = null;

function botDir(botId: string): string {
  return path.join(BOTS_DIR, botId);
}

function logPathOf(botId: string): string {
  return path.join(botDir(botId), "hosting.log");
}

function basePython(): string {
  const configured = getAppSettings().pythonPath.trim();
  if (configured) return configured;
  return process.platform === "win32" ? "python" : "python3";
}

function venvPython(): string {
  return process.platform === "win32"
    ? path.join(VENV_DIR, "Scripts", "python.exe")
    : path.join(VENV_DIR, "bin", "python");
}

/**
 * Per-bot resource ceilings from the admin settings. Each platform gets its own
 * defaults (Discord bots need more than Telegram), so an admin only overrides
 * the values they actually want to tune.
 */
function resourceLimitsFor(platform: Platform): HostingResourceLimits {
  const defaults = defaultResourceLimits(platform);
  const hosting = getAppSettings().hosting;
  return {
    memoryMb: platform === "discord" ? hosting.discordMemoryMb : hosting.telegramMemoryMb,
    cpuPercent: hosting.cpuPercent || defaults.cpuPercent,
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
  const rawLines = entry.logPending;
  entry.logPending = [];
  // Generated bots print __AC_ANALYTICS__ service lines for the editor panel:
  // persist them as analytics events and keep them out of the user-visible log.
  const { visible: lines, events } = splitAnalyticsLines(rawLines);
  try {
    const db = await import("./db.server");
    for (const event of events) {
      try {
        db.recordBotAnalyticsEvent(botId, event);
      } catch (err) {
        log.error("Failed to record bot analytics event", { err, botId, kind: event.kind });
      }
    }
    db.appendBotHostingLogs(botId, entry.runId, lines);
    // Pruning on every flush would be a DELETE every ~400 ms; the file/log
    // table only needs a bounded history, so do it periodically instead.
    entry.logFlushes++;
    // Also prune on the first flush of a run, so many short runs cannot pile up.
    if (entry.logFlushes === 1 || entry.logFlushes % 25 === 0) {
      db.pruneBotHostingLogs(botId, getAppSettings().hosting.logKeepRows);
    }
  } catch (err) {
    log.error("Failed to persist hosting log", { err, botId });
  }
}

/**
 * Rotates hosting.log once it grows past the configured size. Runs async so the
 * stream can be closed before the file is renamed (required on Windows), then
 * reopens an empty log for the still-running bot.
 */
async function rotateLog(entry: ManagedBot): Promise<void> {
  if (entry.rotatingLog) return;
  entry.rotatingLog = true;
  const file = entry.logPath;
  const stream = entry.stream;
  entry.stream = null;
  try {
    if (stream) {
      await new Promise<void>((resolve) => stream.end(resolve));
    }
    const keep = getAppSettings().hosting.logRotateFiles;
    if (keep > 0) {
      rmSync(`${file}.${keep}`, { force: true });
      for (let i = keep - 1; i >= 1; i--) {
        if (existsSync(`${file}.${i}`)) renameSync(`${file}.${i}`, `${file}.${i + 1}`);
      }
      if (existsSync(file)) renameSync(file, `${file}.1`);
    }
    // The bot may have stopped while the old stream was closing: never reopen a
    // file for a process that is no longer running.
    if (entry.stopping || (entry.status !== "starting" && entry.status !== "running")) {
      return;
    }
    entry.stream = createWriteStream(file, { flags: "a" });
    entry.stream.write(`\n[${new Date().toISOString()}] [hosting] Log rotated.\n`);
  } catch (err) {
    log.error("Failed to rotate hosting log", { err, botId: entry.opts.botId });
    if (!entry.stopping && (entry.status === "starting" || entry.status === "running")) {
      entry.stream = createWriteStream(file, { flags: "a" });
    }
  } finally {
    entry.rotatingLog = false;
  }
}

/** Appends text to the tail and queues complete lines for SQLite. */
function writeLog(entry: ManagedBot, botId: string, chunk: string): void {
  entry.stream?.write(chunk);
  if (entry.stream && entry.stream.bytesWritten >= getAppSettings().hosting.logRotateBytes) {
    void rotateLog(entry);
  }
  const visibleChunk = chunk
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("__AC_ANALYTICS__"))
    .join("\n");
  entry.logTail = (entry.logTail + visibleChunk).slice(-LOG_TAIL_CHARS);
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
 * Minimum gap between two alert emails for the same bot. A bot that keeps
 * crashing and recovering must not flood the owner's inbox: alerts still land
 * in the panel and the in-app mailbox, but email is sent at most once per
 * 30 minutes per bot.
 */
export const HOSTING_ALERT_EMAIL_COOLDOWN_MS = 30 * 60_000;

/** Last time an alert email went out for a bot (wall-clock ms). */
const lastAlertEmailAt = new Map<string, number>();

/** True when the email cooldown has passed; claims the slot when it has. */
export function claimAlertEmailSlot(botId: string, now = Date.now()): boolean {
  const last = lastAlertEmailAt.get(botId);
  if (last !== undefined && now - last < HOSTING_ALERT_EMAIL_COOLDOWN_MS) return false;
  lastAlertEmailAt.set(botId, now);
  return true;
}

/**
 * Tells the bot owner (in-app mailbox and real email) that the hosted process
 * stopped with an error, and records the alert for monitoring. Best-effort: a
 * mail failure must not break hosting.
 */
async function notifyBotDown(
  entry: ManagedBot,
  botId: string,
  reason: string,
  kind: "down" | "restart_gave_up" | "resource_limit" = "down",
): Promise<void> {
  if (entry.notifiedDown) return;
  entry.notifiedDown = true;
  try {
    const db = await import("./db.server");
    db.addBotHostingAlert({
      botId,
      userId: entry.userId,
      kind,
      severity: "error",
      message: reason,
    });
    const user = db.getUserById(entry.userId);
    if (!user) return;
    const { storedContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(storedContentLocale(db.getUserLocale(user.id)));
    const path = `/bots/${botId}`;
    const settingsPath = "/account#notifications";
    const detail = reason.trim().slice(-1200) || "—";
    const subject = mails.botDownSubject(entry.botName);
    db.createMail(
      entry.userId,
      subject,
      mails.botDownBody(entry.botName, detail, path, settingsPath),
      "hosting",
      JSON.stringify({ botId }),
    );
    if (!db.getUserBotDownEmail(user.id)) return;
    if (!claimAlertEmailSlot(botId)) return;
    const { sendEmail } = await import("./email.server");
    const base = appBaseUrlSafe();
    await sendEmail({
      to: user.email,
      subject,
      text: mails.botDownBody(entry.botName, detail, `${base}${path}`, `${base}${settingsPath}`),
    });
  } catch (err) {
    log.error("Failed to notify the owner about a stopped bot", { err, botId });
  }
}

/** Unhealthy/recovered alerts: shorter messages than a full crash report. */
async function notifyHealth(
  entry: ManagedBot,
  botId: string,
  kind: "unhealthy" | "recovered",
  reason: string,
): Promise<void> {
  try {
    const db = await import("./db.server");
    db.addBotHostingAlert({
      botId,
      userId: entry.userId,
      kind,
      severity: kind === "unhealthy" ? "warning" : "info",
      message: reason,
    });
    const user = db.getUserById(entry.userId);
    if (!user) return;
    const { storedContentLocale } = await import("./server-locale.server");
    const { hostingMail } = await import("./i18n/hosting-mail");
    const path = `/bots/${botId}`;
    const base = appBaseUrlSafe();
    const mail = hostingMail(
      storedContentLocale(db.getUserLocale(user.id)),
      kind,
      entry.botName,
      reason.slice(-1200),
      `${base}${path}`,
      `${base}/account#notifications`,
    );
    db.createMail(entry.userId, mail.subject, mail.text, "hosting", JSON.stringify({ botId }));
    if (!db.getUserBotDownEmail(user.id)) return;
    if (!claimAlertEmailSlot(botId)) return;
    const { sendEmail } = await import("./email.server");
    await sendEmail({ to: user.email, subject: mail.subject, text: mail.text });
  } catch (err) {
    log.error("Failed to notify the owner about bot health", { err, botId, kind });
  }
}

function emptyHealth() {
  return { ok: null, checkedAt: null, error: null, failures: 0 };
}

function emptyState(): HostingRuntimeState {
  return {
    status: "stopped",
    pid: null,
    startedAt: null,
    stoppedAt: null,
    lastError: null,
    versionId: null,
    mode: "polling",
    restarts: 0,
    health: emptyHealth(),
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
      mode: entry.mode,
      webhook_secret: entry.webhookSecret,
      webhook_port: entry.webhookPort,
      restarts: entry.restarts,
      health_ok: entry.healthOk === null ? null : entry.healthOk ? 1 : 0,
      health_checked_at: entry.healthCheckedAt,
      health_error: entry.healthError,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    log.error("Failed to persist hosting state", { err, botId });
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

/** Public webhook path served by this app and proxied to the bot process. */
function webhookPathOf(botId: string, secret: string): string {
  return `/api/hosting/webhook/${botId}/${secret}`;
}

/** True when webhook delivery is possible: Telegram + public origin + admin switch. */
function webhookUsable(platform: Platform): boolean {
  return platform !== "discord" && getAppSettings().hosting.webhookEnabled && !!appBaseUrlSafe();
}

/** Asks the OS for a free loopback port (the bot listens there for updates). */
function allocatePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => (port ? resolve(port) : reject(new Error("no free port"))));
    });
  });
}

/** Removes the Telegram webhook after a webhook-mode bot stops. */
async function clearPlatformWebhook(platform: Platform, token: string): Promise<void> {
  if (platform === "discord") return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Telegram is unreachable or the token is gone; nothing else to clean up.
  }
}

/** Writes the generated project and a .env containing the token plus referenced secrets. */
async function writeProject(opts: StartOptions): Promise<void> {
  const dir = botDir(opts.botId);
  mkdirSync(dir, { recursive: true });
  const webhook =
    opts.mode === "webhook" && opts.webhookPort && opts.webhookSecret
      ? {
          port: opts.webhookPort,
          secret: opts.webhookSecret,
          path: webhookPathOf(opts.botId, opts.webhookSecret),
          url: `${appBaseUrlSafe()}${webhookPathOf(opts.botId, opts.webhookSecret)}`,
        }
      : undefined;
  const mediaServer = await import("./media.server");
  const { files: mediaFiles } = await mediaServer.mediaAssetsForFlow(opts.botId, opts.flow);
  const mediaPaths = new Map(
    Object.keys(mediaFiles).map((p) => {
      const file = p.slice(p.lastIndexOf("/") + 1);
      const dot = file.lastIndexOf(".");
      return [dot > 0 ? file.slice(0, dot) : file, p];
    }),
  );
  const files = generateBotFiles(opts.botName, opts.flow, "single", opts.platform, {
    secretValues: opts.secretValues,
    ...(webhook ? { webhook } : {}),
    mediaPaths,
  });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content, "utf8");
  }
  for (const [name, content] of Object.entries(mediaFiles)) {
    const target = path.join(dir, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  const envLines = [`${opts.tokenName}=${envValue(opts.token)}`];
  envLines.push(...secretEnvLines(flowSecretRefs(opts.flow), opts.secretValues));
  if (webhook) {
    envLines.push(
      "",
      "# Режим webhook (выдаётся хостингом AnyConstructor)",
      "WEBHOOK_MODE=1",
      `WEBHOOK_PORT=${webhook.port}`,
      `WEBHOOK_PATH=${webhook.path}`,
      `WEBHOOK_URL=${webhook.url}`,
      `WEBHOOK_SECRET=${webhook.secret}`,
    );
  }
  // The .env holds the decrypted bot token and secret values: keep it owner-only.
  writeFileSecure(path.join(dir, ".env"), `${envLines.join("\n")}\n`);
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
  }, getAppSettings().hosting.resourcePollMs);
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
  void notifyBotDown(entry, botId, reason, "resource_limit");
  const pid = entry.child?.pid;
  if (pid) void killTree(pid);
}

// ---------------------------------------------------------------------------
// Health checks: process alive is not enough — also ask the platform API that
// the token still works. Repeated failures restart the bot and alert the owner.
// ---------------------------------------------------------------------------

/** Verifies the bot token against the platform API; null = healthy. */
async function probePlatform(platform: Platform, token: string): Promise<string | null> {
  const signal = AbortSignal.timeout(8_000);
  try {
    if (platform === "telegram") {
      const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
      } | null;
      if (res.ok && data?.ok) return null;
      return `Telegram getMe failed (${res.status})${data?.description ? `: ${data.description}` : ""}`;
    }
    const res = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bot ${token}` },
      signal,
    });
    if (res.ok) return null;
    return `Discord API /users/@me failed (${res.status})`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Never persist a message that could echo the token back to the UI.
    return message.split(token).join("***") || "health probe failed";
  }
}

function stopHealthChecks(entry: ManagedBot): void {
  if (entry.healthTimer) {
    clearInterval(entry.healthTimer);
    entry.healthTimer = null;
  }
}

function startHealthChecks(entry: ManagedBot, botId: string): void {
  stopHealthChecks(entry);
  const timer = setInterval(() => {
    void checkHealth(entry, botId);
  }, getAppSettings().hosting.healthCheckMs);
  timer.unref?.();
  entry.healthTimer = timer;
}

async function checkHealth(entry: ManagedBot, botId: string): Promise<void> {
  const pid = entry.child?.pid;
  if (!pid || entry.stopping || entry.killReason || entry.status !== "running") return;
  const error = await probePlatform(entry.opts.platform, entry.opts.token);
  // The bot may have been stopped/restarted while the probe was in flight.
  if (managed.get(botId) !== entry || entry.child?.pid !== pid) return;

  const now = new Date().toISOString();
  entry.healthCheckedAt = now;
  if (!error) {
    entry.healthOk = true;
    entry.healthError = null;
    entry.healthFailures = 0;
    if (entry.healthDown) {
      entry.healthDown = false;
      writeLog(entry, botId, `[hosting] Health check recovered.\n`);
      void notifyHealth(entry, botId, "recovered", "Health check is passing again.");
    }
    void persist(entry, botId);
    return;
  }

  entry.healthOk = false;
  entry.healthError = error;
  entry.healthFailures += 1;
  const threshold = getAppSettings().hosting.healthFailureThreshold;
  if (entry.healthFailures < threshold) {
    writeLog(
      entry,
      botId,
      `[hosting] Health check failed (${entry.healthFailures}/${threshold}): ${error}\n`,
    );
    void persist(entry, botId);
    return;
  }

  const reason = `Health check failed ${entry.healthFailures} times: ${error}`;
  writeLog(entry, botId, `[hosting] ${reason}\n[hosting] Restarting the bot.\n`);
  entry.healthDown = true;
  entry.status = "error";
  entry.lastError = reason;
  void persist(entry, botId);
  void notifyHealth(entry, botId, "unhealthy", reason);
  // Killing the child makes the normal exit handler schedule the backoff restart.
  const currentPid = entry.child?.pid;
  if (currentPid) await killTree(currentPid);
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
  /** Long polling (default) or Telegram webhook delivery. */
  mode?: "polling" | "webhook";
  /** Internal: both are generated once and reused across restarts/reconciles. */
  webhookPort?: number | null;
  webhookSecret?: string | null;
  /** Internal: resume after a server restart (keeps the log file, attempts). */
  resume?: boolean;
  /** Internal: consecutive crash restarts carried over from SQLite. */
  restartAttempts?: number;
  /** Internal: lifetime restarts carried over from SQLite. */
  restarts?: number;
};

function markStable(entry: ManagedBot, botId: string): void {
  if (entry.stableTimer) clearTimeout(entry.stableTimer);
  entry.stableTimer = setTimeout(() => {
    entry.stableTimer = null;
    if (entry.status !== "running") return;
    if (entry.restartAttempts === 0) return;
    entry.restartAttempts = 0;
    void persist(entry, botId);
  }, getAppSettings().hosting.stableMs);
  entry.stableTimer.unref?.();
}

function scheduleRestart(entry: ManagedBot, botId: string, reason: string): void {
  if (entry.stopping || entry.killReason || entry.restartTimer) return;
  if (!entry.desiredRunning) return;

  const maxAttempts = getAppSettings().hosting.maxRestartAttempts;
  const attempt = entry.restartAttempts;
  if (attempt >= maxAttempts) {
    entry.status = "error";
    entry.lastError = `${reason} (auto-restart gave up after ${attempt} attempts)`;
    entry.desiredRunning = false;
    entry.restartAttempts = 0;
    writeLog(entry, botId, `[hosting] Auto-restart gave up after ${attempt} attempts; stopping.\n`);
    void persist(entry, botId);
    void notifyBotDown(entry, botId, entry.lastError, "restart_gave_up");
    return;
  }

  const delay = restartDelayMs(attempt);
  entry.restartAttempts = attempt + 1;
  entry.restarts += 1;
  entry.status = "starting";
  entry.lastError = reason;
  entry.stoppedAt = new Date().toISOString();
  writeLog(
    entry,
    botId,
    `[hosting] Crashed; restarting in ${Math.round(delay / 1000)}s ` +
      `(attempt ${attempt + 1}/${maxAttempts})…\n`,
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
      startHealthChecks(entry, botId);
      markStable(entry, botId);
    });

    child.once("error", (err) => {
      if (!isCurrent()) return;
      entry.child = null;
      entry.pid = null;
      entry.stoppedAt = new Date().toISOString();
      entry.lastError = err.message;
      stopWatchdog(entry);
      stopHealthChecks(entry);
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
      stopHealthChecks(entry);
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
  stopHealthChecks(entry);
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

  // Webhook delivery needs a public HTTPS origin and the admin switch. Asking
  // for webhook without either safely degrades to long polling.
  const requested = normalizeHostingMode(opts.mode, opts.platform);
  const mode: "polling" | "webhook" =
    requested === "webhook" && webhookUsable(opts.platform) ? "webhook" : "polling";
  const webhookPort = mode === "webhook" ? (opts.webhookPort ?? (await allocatePort())) : null;
  const webhookSecret =
    mode === "webhook" ? (opts.webhookSecret ?? randomUUID().replace(/-/g, "")) : null;
  const resolved: StartOptions = { ...opts, mode, webhookPort, webhookSecret };

  await writeProject(resolved);
  if (!opts.resume) writeFileSync(logPathOf(opts.botId), "", "utf8");

  const now = new Date().toISOString();
  const entry: ManagedBot = {
    userId: resolved.userId,
    botName: resolved.botName,
    versionId: resolved.versionId ?? null,
    opts: resolved,
    limits: resourceLimitsFor(resolved.platform),
    runId: randomUUID(),
    child: null,
    stream: null,
    status: "starting",
    pid: null,
    startedAt: now,
    stoppedAt: null,
    lastError: null,
    logPath: logPathOf(resolved.botId),
    logTail: "",
    logPartial: "",
    logPending: [],
    logTimer: null,
    logFlushes: 0,
    stopping: false,
    desiredRunning: true,
    killReason: null,
    notifiedDown: false,
    restartAttempts: resolved.restartAttempts ?? 0,
    restarts: resolved.restarts ?? 0,
    restartTimer: null,
    stableTimer: null,
    watchdogTimer: null,
    healthTimer: null,
    healthFailures: 0,
    healthDown: false,
    healthOk: null,
    healthCheckedAt: null,
    healthError: null,
    mode,
    webhookSecret,
    webhookPort,
    webhookPath: webhookSecret ? webhookPathOf(resolved.botId, webhookSecret) : null,
    rotatingLog: false,
    cpuSample: null,
  };
  managed.set(resolved.botId, entry);
  await persist(entry, resolved.botId);
  void launch(entry, resolved);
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
      log.error("Failed to clear hosting state", { err, botId });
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
  if (entry.mode === "webhook") void clearPlatformWebhook(entry.opts.platform, entry.opts.token);
  const child = entry.child;
  entry.child = null;
  if (child?.pid) await killTree(child.pid);
  await finalizeLogs(entry, botId);
  await persist(entry, botId);
}

/** Removes the bot's working directory, logs and its hosting row (used when deleting a bot). */
export async function removeHosting(botId: string): Promise<void> {
  await stopHosting(botId);
  managed.delete(botId);
  lastAlertEmailAt.delete(botId);
  try {
    rmSync(botDir(botId), { recursive: true, force: true });
  } catch (err) {
    log.error("Failed to remove hosting directory", { err, botId });
  }
  try {
    const db = await import("./db.server");
    db.deleteBotHostingLogs(botId);
    db.deleteBotHosting(botId);
  } catch (err) {
    log.error("Failed to delete hosting row", { err, botId });
  }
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
  return null;
}

/**
 * Runs once per server process from src/server.ts. Kills child processes that
 * survived a crash of the previous server and resumes every bot the user had
 * running, rebuilding its launch options from SQLite.
 */
export function reconcileHosting(): Promise<void> {
  reconcilePromise ??= reconcileOnce().catch((err) => {
    log.error("Failed to reconcile bot hosting", { err });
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
      log.info("Killing orphaned bot process", { pid: row.pid, botId: row.bot_id });
      await killTree(row.pid);
    }
  }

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
      log.error("Cannot resume bot", { botId: row.bot_id, reason });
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

    if (row.restart_attempts >= getAppSettings().hosting.maxRestartAttempts) {
      fail("Auto-restart gave up before the server restart; start the bot manually.");
      continue;
    }

    const bot = db.getBot(row.user_id, row.bot_id);
    if (!bot) {
      fail("The bot no longer exists or the owner lost access.");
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
        mode: normalizeHostingMode(row.mode, platform),
        webhookPort: row.webhook_port ?? null,
        webhookSecret: row.webhook_secret ?? null,
        resume: true,
        restartAttempts: row.restart_attempts,
        restarts: row.restarts ?? 0,
      });
      log.info("Resumed bot after server restart", { botId: bot.id, name: bot.name });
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
      mode: entry.mode,
      restarts: entry.restarts,
      health: {
        ok: entry.healthOk,
        checkedAt: entry.healthCheckedAt,
        error: entry.healthError,
        failures: entry.healthFailures,
      },
    };
  }

  try {
    const db = await import("./db.server");
    const record = db.getBotHosting(botId);
    if (!record) return emptyState();
    const mode = normalizeHostingMode(record.mode, "telegram");
    const health = {
      ok: record.health_ok === null ? null : record.health_ok === 1,
      checkedAt: record.health_checked_at ?? null,
      error: record.health_error ?? null,
      failures: 0,
    };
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
        mode,
        restarts: record.restarts ?? 0,
        health,
      };
    }
    return {
      status: record.status,
      pid: record.pid,
      startedAt: record.started_at,
      stoppedAt: record.stopped_at,
      lastError: record.last_error,
      versionId: record.version_id ?? null,
      mode,
      restarts: record.restarts ?? 0,
      health,
    };
  } catch (err) {
    log.error("Failed to read hosting state", { err, botId });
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
      return splitAnalyticsLines(combined.split("\n"))
        .visible.join("\n")
        .slice(-LOG_TAIL_CHARS)
        .trim();
    }
  } catch (err) {
    log.error("Failed to read hosting logs", { err, botId });
  }
  try {
    const file = logPathOf(botId);
    if (!existsSync(file)) return "";
    return splitAnalyticsLines(readFileSync(file, "utf8").slice(-LOG_TAIL_CHARS).split("\n"))
      .visible.join("\n")
      .trim();
  } catch {
    return "";
  }
}

const MAX_WEBHOOK_BYTES = 1_000_000;

/**
 * Reads a request body without buffering past `max` bytes. `Request.text()`
 * would happily buffer an unbounded chunked upload from the public internet
 * before the size check ran; the declared length is only a fast path.
 */
async function readBodyBounded(request: Request, max: number): Promise<ArrayBuffer | null> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}

/**
 * Compares the URL secret without leaking its prefix through timing. Length
 * mismatches are rejected before the constant-time compare (timingSafeEqual
 * throws on different lengths).
 */
function secretsMatch(expected: string | null, actual: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Proxies a Telegram webhook update from the public app URL to the bot's local
 * aiohttp server. The URL secret is the auth check; unknown/stopped bots get a
 * 404 so the proxy leaks nothing about which bots exist.
 */
export async function handleHostingWebhook(
  request: Request,
  botId: string,
  secret: string,
): Promise<Response> {
  const entry = managed.get(botId);
  if (
    !entry ||
    entry.mode !== "webhook" ||
    !entry.webhookPort ||
    !entry.webhookPath ||
    !secretsMatch(entry.webhookSecret, secret)
  ) {
    return new Response("Not found", { status: 404 });
  }
  if (entry.status !== "running" && entry.status !== "starting") {
    return new Response("Bot is not running", { status: 503 });
  }
  const body = await readBodyBounded(request, MAX_WEBHOOK_BYTES);
  if (!body) return new Response("Payload too large", { status: 413 });
  try {
    const upstream = await fetch(`http://127.0.0.1:${entry.webhookPort}${entry.webhookPath}`, {
      method: "POST",
      headers: {
        "content-type": request.headers.get("content-type") ?? "application/json",
        "x-telegram-bot-api-secret-token": secret,
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(null, { status: upstream.ok ? 200 : 502 });
  } catch {
    return new Response("Bot is unreachable", { status: 502 });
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
