import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Integration test against a real throwaway SQLite file: uptime snapshots are
 * persisted by the db layer, so the deduplication, retention and listing SQL
 * must run against the actual schema.
 */
const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-db-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");

const db = await import("@/lib/db.server");

afterAll(() => {
  delete process.env["ANYCONSTRUCTOR_DB_PATH"];
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL files locked while the module's handle is open.
  }
});

function seedBot(): { userId: string; botId: string } {
  const user = db.createUser(
    `samples-${Math.random().toString(36).slice(2)}@example.com`,
    "correct-horse-battery",
    "Samples",
    "en",
  );
  const bot = db.createBot(user.id, "samples", "telegram");
  return { userId: user.id, botId: bot.id };
}

describe("bot hosting samples", () => {
  it("records a first snapshot and skips identical snapshots inside the interval", () => {
    const { botId } = seedBot();
    const t0 = Date.parse("2026-01-01T00:00:00.000Z");

    expect(db.recordBotHostingSample(botId, "running", 1, t0)).toBe(true);
    expect(db.recordBotHostingSample(botId, "running", 1, t0 + 5_000)).toBe(false);
    // A state change is recorded at once.
    expect(db.recordBotHostingSample(botId, "running", 0, t0 + 10_000)).toBe(true);
    expect(db.recordBotHostingSample(botId, "running", 1, t0 + 20_000)).toBe(true);
    // The same state again is recorded once the interval has passed.
    expect(db.recordBotHostingSample(botId, "running", 1, t0 + 90_000)).toBe(true);

    const rows = db.listBotHostingSamples(botId, "2026-01-01T00:00:00.000Z");
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.status)).toEqual(["running", "running", "running", "running"]);
    expect(rows.map((row) => row.health_ok)).toEqual([1, 0, 1, 1]);
  });

  it("prunes snapshots older than the retention window", () => {
    const { botId } = seedBot();
    const t0 = Date.parse("2026-02-01T00:00:00.000Z");
    db.recordBotHostingSample(botId, "running", 1, t0);
    const t1 = t0 + 8 * 24 * 60 * 60 * 1000;
    db.recordBotHostingSample(botId, "stopped", 0, t1);

    const all = db.listBotHostingSamples(botId, "2000-01-01T00:00:00.000Z");
    expect(all).toHaveLength(1);
    expect(all[0]!.status).toBe("stopped");
  });

  it("lists only the requested bot after the since cutoff, oldest first", () => {
    const first = seedBot();
    const second = seedBot();
    const t0 = Date.parse("2026-03-01T00:00:00.000Z");
    db.recordBotHostingSample(first.botId, "starting", null, t0);
    db.recordBotHostingSample(first.botId, "running", 1, t0 + 120_000);
    db.recordBotHostingSample(second.botId, "running", 1, t0 + 120_000);

    const filtered = db.listBotHostingSamples(first.botId, new Date(t0 + 60_000).toISOString());
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.status).toBe("running");
    expect(filtered.every((row) => row.bot_id === first.botId)).toBe(true);
  });

  it("records a snapshot whenever the hosting state is saved", () => {
    const { userId, botId } = seedBot();
    const now = new Date().toISOString();
    db.saveBotHosting({
      bot_id: botId,
      user_id: userId,
      status: "running",
      pid: 4242,
      started_at: now,
      stopped_at: null,
      last_error: null,
      version_id: null,
      desired_running: 1,
      restart_attempts: 0,
      mode: "polling",
      webhook_secret: null,
      webhook_port: null,
      restarts: 0,
      health_ok: 1,
      health_checked_at: now,
      health_error: null,
      updated_at: now,
    });

    const rows = db.listBotHostingSamples(botId, "2000-01-01T00:00:00.000Z");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "running", health_ok: 1 });
  });
});
