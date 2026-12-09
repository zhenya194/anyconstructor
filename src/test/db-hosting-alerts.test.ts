import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * Integration test against a real throwaway SQLite file (ANYCONSTRUCTOR_DB_PATH).
 * The rest of the suite mocks the db layer, so this is the only place that
 * exercises the actual SQL of the hosting-alert windows.
 */
const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-db-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");

const db = await import("@/lib/db.server");

afterAll(() => {
  delete process.env["ANYCONSTRUCTOR_DB_PATH"];
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL files locked while the module's handle is open;
    // the temp dir is left to the OS instead of failing the suite.
  }
});

function seedBot(): { userId: string; botId: string } {
  const user = db.createUser(
    `alerts-${Math.random().toString(36).slice(2)}@example.com`,
    "correct-horse-battery",
    "Alerts",
    "en",
  );
  const bot = db.createBot(user.id, "alerts", "telegram");
  return { userId: user.id, botId: bot.id };
}

function addAlerts(botId: string, userId: string, count: number) {
  for (let i = 0; i < count; i++) {
    db.addBotHostingAlert({
      botId,
      userId,
      kind: "down",
      severity: "error",
      message: `alert ${i}`,
    });
  }
}

describe("bot hosting alerts retention", () => {
  it("keeps exactly the newest 100 alerts per bot", () => {
    const { userId, botId } = seedBot();

    addAlerts(botId, userId, 105);

    const kept = db.listBotHostingAlerts(botId, 200);
    expect(kept).toHaveLength(100);
    // Newest ones survive, oldest five are dropped (the list is oldest-first).
    expect(kept.at(-1)!.message).toBe("alert 104");
    expect(kept[0]!.message).toBe("alert 5");
  });

  it("retains alerts of one bot independently from another bot", () => {
    const first = seedBot();
    const second = seedBot();
    addAlerts(first.botId, first.userId, 101);
    addAlerts(second.botId, second.userId, 3);

    expect(db.listBotHostingAlerts(first.botId, 200)).toHaveLength(100);
    expect(db.listBotHostingAlerts(second.botId, 200)).toHaveLength(3);
  });
});
