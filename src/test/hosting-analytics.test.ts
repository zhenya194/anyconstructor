import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { splitAnalyticsLines } from "@/lib/analytics-events";

/**
 * The hosting flush path (`flushLogs` in hosting.server.ts) splits the bot's
 * output lines with `splitAnalyticsLines`, records the events and persists
 * only the visible lines. This test drives that exact contract against a
 * real throwaway SQLite file: the same lines a generated bot prints must
 * produce events in the DB and never appear in the stored log. The live
 * process path itself needs a pip-installed venv, so it is covered by the
 * codegen tests (marker emission) + this sink contract instead.
 */

const serverMock = vi.hoisted(() => {
  const cookies = new Map<string, string>();
  const headers = new Map<string, string>();
  const state: { ip: string | undefined } = { ip: "203.0.113.7" };
  return { cookies, headers, state };
});

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (name: string) => serverMock.cookies.get(name),
  setCookie: (name: string, value: string) => {
    serverMock.cookies.set(name, value);
  },
  deleteCookie: (name: string) => {
    serverMock.cookies.delete(name);
  },
  getRequestHeader: (name: string) => serverMock.headers.get(name),
  getRequestIP: () => serverMock.state.ip,
}));

const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-hosting-analytics-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");
process.env["ANYCONSTRUCTOR_SECRET_KEY"] = "hosting-analytics-test-key";

const db = await import("@/lib/db.server");

afterAll(() => {
  delete process.env["ANYCONSTRUCTOR_DB_PATH"];
  delete process.env["ANYCONSTRUCTOR_SECRET_KEY"];
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL files locked while the module handle is open.
  }
});

describe("hosting analytics ingestion (flushLogs contract)", () => {
  it("records valid events, drops broken ones and keeps markers out of the log", () => {
    const user = db.createUser("hosting-ingest@example.test", "owner-password", "Owner");
    const bot = db.createBot(user.id, "Marker bot", "telegram");

    const output = [
      "boot ok",
      '__AC_ANALYTICS__ {"kind":"command","user_id":4242,"command":"start"}',
      "__AC_ANALYTICS__ {broken json",
      '__AC_ANALYTICS__ {"kind":"message","user_id":4242}',
      '__AC_ANALYTICS__ {"kind":"callback","user_id":777,"command":"menu"}',
      "__AC_ANALYTICS__ " + '{"kind":"message","user_id":4242,"text":"must not be stored"}',
      "done ok",
    ];

    const { visible, events } = splitAnalyticsLines(output);
    expect(visible).toEqual(["boot ok", "done ok"]);
    expect(events).toHaveLength(4);

    // Exactly what flushLogs does:
    for (const event of events) db.recordBotAnalyticsEvent(bot.id, event);
    db.appendBotHostingLogs(bot.id, "test-run", visible);

    const summary = db.getBotAnalyticsSummary(bot.id);
    expect(summary.totalEvents).toBe(4);
    expect(summary.totalMessages).toBe(2);
    expect(summary.totalUsers).toBe(2);
    expect(summary.topCommands[0]).toEqual({ kind: "callback", command: "menu", count: 1 });

    const storedLog = db.readBotHostingLogTail(bot.id, 8000);
    expect(storedLog).toBe("boot ok\ndone ok");
  });
});
