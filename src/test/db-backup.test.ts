import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backupDatabase,
  backupIntervalHours,
  DEFAULT_BACKUP_INTERVAL_HOURS,
  startBackupScheduler,
} from "@/lib/db-backup.server";

let workDir: string;

function createDatabase(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, "app.db");
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)");
    db.prepare("INSERT INTO notes (body) VALUES (?)").run("backup me");
  } finally {
    db.close();
  }
  return dbPath;
}

beforeEach(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "anyconstructor-backup-"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(workDir, { recursive: true, force: true });
});

describe("backupDatabase", () => {
  it("writes a readable snapshot that keeps the data", () => {
    const dbPath = createDatabase(workDir);
    const outDir = path.join(workDir, "backups");

    const result = backupDatabase({ dbPath, outDir, now: new Date("2026-01-02T03:04:05.678Z") });

    expect(path.basename(result.path)).toBe("app-2026-01-02T03-04-05-678Z.db");
    expect(result.sizeBytes).toBeGreaterThan(0);

    const backup = new DatabaseSync(result.path, { readOnly: true });
    try {
      const row = backup.prepare("SELECT body FROM notes").get() as { body: string };
      expect(row.body).toBe("backup me");
    } finally {
      backup.close();
    }
  });

  it("defaults to data/app.db and data/backups under the working directory", () => {
    const originalCwd = process.cwd();
    process.chdir(workDir);
    try {
      const dbPath = createDatabase(path.join(workDir, "data"));
      expect(dbPath).toBe(path.join(workDir, "data", "app.db"));

      const result = backupDatabase();
      expect(result.path.startsWith(path.join(workDir, "data", "backups"))).toBe(true);
      expect(readdirSync(path.join(workDir, "data", "backups"))).toHaveLength(1);
    } finally {
      process.chdir(originalCwd);
    }
  });
});

describe("backupIntervalHours", () => {
  it("falls back to the daily default when unset or empty", () => {
    expect(backupIntervalHours(undefined)).toBe(DEFAULT_BACKUP_INTERVAL_HOURS);
    expect(backupIntervalHours("  ")).toBe(DEFAULT_BACKUP_INTERVAL_HOURS);
  });

  it("accepts a positive number of hours", () => {
    expect(backupIntervalHours("6")).toBe(6);
    expect(backupIntervalHours("0.5")).toBe(0.5);
  });

  it("treats zero as 'disabled'", () => {
    expect(backupIntervalHours("0")).toBe(0);
  });

  it("warns and keeps the default for invalid values", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(backupIntervalHours("soon")).toBe(DEFAULT_BACKUP_INTERVAL_HOURS);
    expect(backupIntervalHours("-3")).toBe(DEFAULT_BACKUP_INTERVAL_HOURS);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("reads DB_BACKUP_INTERVAL_HOURS by default", () => {
    const original = process.env["DB_BACKUP_INTERVAL_HOURS"];
    process.env["DB_BACKUP_INTERVAL_HOURS"] = "12";
    try {
      expect(backupIntervalHours()).toBe(12);
    } finally {
      if (original === undefined) delete process.env["DB_BACKUP_INTERVAL_HOURS"];
      else process.env["DB_BACKUP_INTERVAL_HOURS"] = original;
    }
  });
});

describe("startBackupScheduler", () => {
  it("does not run immediately and repeats on the configured interval", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const stop = startBackupScheduler({ intervalMs: 1000, run });

    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(run).toHaveBeenCalledTimes(3);

    stop();
    vi.advanceTimersByTime(3000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("stays alive after a failed backup and logs the error", () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn(() => {
      throw new Error("disk full");
    });
    const stop = startBackupScheduler({ intervalMs: 1000, run });

    vi.advanceTimersByTime(2000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledTimes(2);
    stop();
  });

  it("skips a tick that starts while the previous backup is still running", () => {
    vi.useFakeTimers();
    const run = vi.fn(() => {
      // Re-enter the timer while the callback is still marked as running.
      vi.advanceTimersByTime(1000);
    });
    const stop = startBackupScheduler({ intervalMs: 1000, run });
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
    stop();
  });

  it("is disabled for a zero or negative interval", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const run = vi.fn();

    const stopZero = startBackupScheduler({ intervalMs: 0, run });
    const stopNegative = startBackupScheduler({ intervalMs: -1, run });
    expect(log).toHaveBeenCalledTimes(2);
    expect(run).not.toHaveBeenCalled();
    stopZero();
    stopNegative();
  });

  it("uses the default backup writer when no runner is injected", () => {
    vi.useFakeTimers();
    const originalCwd = process.cwd();
    process.chdir(workDir);
    try {
      createDatabase(path.join(workDir, "data"));
      const stop = startBackupScheduler({ intervalMs: 1000 });

      vi.advanceTimersByTime(1000);
      expect(readdirSync(path.join(workDir, "data", "backups"))).toHaveLength(1);
      stop();
    } finally {
      process.chdir(originalCwd);
    }
  });

  it("derives the interval from the environment when not overridden", () => {
    const original = process.env["DB_BACKUP_INTERVAL_HOURS"];
    process.env["DB_BACKUP_INTERVAL_HOURS"] = "0";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const stop = startBackupScheduler();
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining("Scheduled database backups are disabled"),
        expect.objectContaining({ component: "db-backup" }),
      );
      stop();
    } finally {
      if (original === undefined) delete process.env["DB_BACKUP_INTERVAL_HOURS"];
      else process.env["DB_BACKUP_INTERVAL_HOURS"] = original;
    }
  });
});
