/**
 * Runtime-tunable application settings.
 *
 * Historically these lived in environment variables (HOSTING_*,
 * ANYCONSTRUCTOR_PYTHON). They are ordinary operational knobs, not deployment
 * secrets, so they are stored in SQLite and edited from
 * the admin panel instead. `.env` is now reserved for credentials and the
 * few values that must be known before the database opens.
 *
 * This module is pure: parsing and defaults are shared with the admin UI and
 * tests. `app-settings.server.ts` adds the SQLite persistence.
 */
import { DEFAULT_AI_SETTINGS, normalizeAiSettings, type AiSettings } from "./ai-providers";

export type { AiProvider, AiSettings } from "./ai-providers";

export type HostingSettings = {
  /** RSS ceiling for an aiogram bot, in MiB. */
  telegramMemoryMb: number;
  /** RSS ceiling for a discord.py bot, in MiB. */
  discordMemoryMb: number;
  /** Sustained CPU ceiling as a percentage of one core. */
  cpuPercent: number;
  /** How often the resource watchdog samples a running bot. */
  resourcePollMs: number;
  /** A bot staying up this long resets its crash-restart counter. */
  stableMs: number;
  /** Consecutive crash restarts before hosting gives up. */
  maxRestartAttempts: number;
  /** How often a running bot is probed for liveness. */
  healthCheckMs: number;
  /** Consecutive failed probes before the bot is restarted and its owner alerted. */
  healthFailureThreshold: number;
  /** Log lines kept per bot in SQLite (newest first). */
  logKeepRows: number;
  /** Rotate the on-disk hosting.log after it grows past this many bytes. */
  logRotateBytes: number;
  /** Number of rotated log files kept (hosting.log.1 … hosting.log.N). */
  logRotateFiles: number;
  /** Allow Telegram bots to run in webhook mode instead of long polling. */
  webhookEnabled: boolean;
};

export type AppSettings = {
  hosting: HostingSettings;
  /** Python interpreter for the shared bot virtualenv; empty = auto-detect. */
  pythonPath: string;
  /** AI provider and model for the in-editor assistant. Keys stay in .env. */
  ai: AiSettings;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  ai: DEFAULT_AI_SETTINGS,
  hosting: {
    telegramMemoryMb: 192,
    discordMemoryMb: 384,
    cpuPercent: 80,
    resourcePollMs: 15_000,
    stableMs: 60_000,
    maxRestartAttempts: 5,
    healthCheckMs: 30_000,
    healthFailureThreshold: 3,
    logKeepRows: 2_000,
    logRotateBytes: 5 * 1024 * 1024,
    logRotateFiles: 3,
    webhookEnabled: true,
  },
  pythonPath: "",
};

const LIMITS = {
  memoryMb: { min: 32, max: 4096 },
  cpuPercent: { min: 1, max: 100 },
  resourcePollMs: { min: 1_000, max: 600_000 },
  stableMs: { min: 5_000, max: 3_600_000 },
  maxRestartAttempts: { min: 0, max: 20 },
  healthCheckMs: { min: 5_000, max: 3_600_000 },
  healthFailureThreshold: { min: 1, max: 20 },
  logKeepRows: { min: 100, max: 100_000 },
  logRotateBytes: { min: 64 * 1024, max: 512 * 1024 * 1024 },
  logRotateFiles: { min: 0, max: 20 },
} as const;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Merges arbitrary persisted/API input over the defaults. Unknown keys are
 * ignored, numbers are clamped, so a hand-edited row can never crash hosting.
 */
export function normalizeAppSettings(value: unknown): AppSettings {
  const raw = record(value);
  const hosting = record(raw["hosting"]);
  const d = DEFAULT_APP_SETTINGS.hosting;
  const pythonPath = typeof raw["pythonPath"] === "string" ? raw["pythonPath"].trim() : "";
  return {
    hosting: {
      telegramMemoryMb: clampInt(
        hosting["telegramMemoryMb"],
        d.telegramMemoryMb,
        LIMITS.memoryMb.min,
        LIMITS.memoryMb.max,
      ),
      discordMemoryMb: clampInt(
        hosting["discordMemoryMb"],
        d.discordMemoryMb,
        LIMITS.memoryMb.min,
        LIMITS.memoryMb.max,
      ),
      cpuPercent: clampInt(
        hosting["cpuPercent"],
        d.cpuPercent,
        LIMITS.cpuPercent.min,
        LIMITS.cpuPercent.max,
      ),
      resourcePollMs: clampInt(
        hosting["resourcePollMs"],
        d.resourcePollMs,
        LIMITS.resourcePollMs.min,
        LIMITS.resourcePollMs.max,
      ),
      stableMs: clampInt(hosting["stableMs"], d.stableMs, LIMITS.stableMs.min, LIMITS.stableMs.max),
      maxRestartAttempts: clampInt(
        hosting["maxRestartAttempts"],
        d.maxRestartAttempts,
        LIMITS.maxRestartAttempts.min,
        LIMITS.maxRestartAttempts.max,
      ),
      healthCheckMs: clampInt(
        hosting["healthCheckMs"],
        d.healthCheckMs,
        LIMITS.healthCheckMs.min,
        LIMITS.healthCheckMs.max,
      ),
      healthFailureThreshold: clampInt(
        hosting["healthFailureThreshold"],
        d.healthFailureThreshold,
        LIMITS.healthFailureThreshold.min,
        LIMITS.healthFailureThreshold.max,
      ),
      logKeepRows: clampInt(
        hosting["logKeepRows"],
        d.logKeepRows,
        LIMITS.logKeepRows.min,
        LIMITS.logKeepRows.max,
      ),
      logRotateBytes: clampInt(
        hosting["logRotateBytes"],
        d.logRotateBytes,
        LIMITS.logRotateBytes.min,
        LIMITS.logRotateBytes.max,
      ),
      logRotateFiles: clampInt(
        hosting["logRotateFiles"],
        d.logRotateFiles,
        LIMITS.logRotateFiles.min,
        LIMITS.logRotateFiles.max,
      ),
      webhookEnabled: bool(hosting["webhookEnabled"], d.webhookEnabled),
    },
    pythonPath: pythonPath.slice(0, 512),
    ai: normalizeAiSettings(raw["ai"]),
  };
}
