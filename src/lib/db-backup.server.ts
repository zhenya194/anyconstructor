// Scheduled online backups of data/app.db.
//
// Uses SQLite VACUUM INTO, which is safe while the app is running (it reads a
// consistent snapshot including WAL content). Backups contain password hashes
// and personal data — they are written owner-only and live outside git.
import { chmodSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { createLogger } from "./logger";

const log = createLogger({ component: "db-backup" });

export const DEFAULT_BACKUP_INTERVAL_HOURS = 24;

export type BackupOptions = {
  dbPath?: string;
  outDir?: string;
  now?: Date;
};

export type BackupResult = {
  path: string;
  sizeBytes: number;
};

export function backupDatabase(options: BackupOptions = {}): BackupResult {
  const dbPath = options.dbPath ?? path.resolve(process.cwd(), "data", "app.db");
  const outDir = options.outDir ?? path.resolve(process.cwd(), "data", "backups");
  mkdirSync(outDir, { recursive: true });

  const stamp = (options.now ?? new Date()).toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(outDir, `app-${stamp}.db`);

  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.prepare("VACUUM INTO ?").run(outPath);
  } finally {
    db.close();
  }

  // Restrict the backup to the owner (POSIX only; Windows has no chmod 600
  // semantics for ACLs this way, so failures there are expected and ignored).
  try {
    chmodSync(outPath, 0o600);
  } catch {
    // No-op on platforms without POSIX permission bits (e.g. Windows).
  }

  return { path: outPath, sizeBytes: statSync(outPath).size };
}

/**
 * Interval in hours from DB_BACKUP_INTERVAL_HOURS.
 * Unset/empty → the daily default; 0 → scheduling disabled; anything else
 * invalid falls back to the default with a warning instead of silently
 * disabling backups because of a typo.
 */
export function backupIntervalHours(value = process.env["DB_BACKUP_INTERVAL_HOURS"]): number {
  if (value === undefined || value.trim() === "") return DEFAULT_BACKUP_INTERVAL_HOURS;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 0) {
    log.warn("Invalid backup interval; using the default", {
      envVar: "DB_BACKUP_INTERVAL_HOURS",
      value,
      defaultHours: DEFAULT_BACKUP_INTERVAL_HOURS,
    });
    return DEFAULT_BACKUP_INTERVAL_HOURS;
  }
  return hours;
}

export type BackupSchedulerOptions = {
  /** Overrides the env-derived interval. 0 or negative disables scheduling. */
  intervalMs?: number;
  /** Injection point for tests; defaults to backupDatabase(). */
  run?: () => void;
};

/**
 * Starts the periodic backup. Returns a stop function. The timer is unref'd so
 * it never keeps the process (or a test run) alive on its own.
 */
export function startBackupScheduler(options: BackupSchedulerOptions = {}): () => void {
  const intervalMs = options.intervalMs ?? backupIntervalHours() * 60 * 60 * 1000;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    log.info("Scheduled database backups are disabled");
    return () => {};
  }

  const run =
    options.run ??
    (() => {
      const result = backupDatabase();
      log.info("Scheduled database backup written", { path: result.path });
    });

  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    try {
      run();
    } catch (error) {
      // A failed backup must never take the app down; the next tick retries.
      log.error("Scheduled database backup failed", { err: error });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  log.info("Scheduled database backups enabled", {
    intervalMinutes: Math.round(intervalMs / 60_000),
  });
  return () => clearInterval(timer);
}
