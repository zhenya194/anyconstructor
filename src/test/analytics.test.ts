import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import {
  ANALYTICS_MARKER,
  isAnalyticsLine,
  parseAnalyticsLine,
  splitAnalyticsLines,
} from "@/lib/analytics-events";

/**
 * Parser unit tests plus DB-layer integration against a throwaway SQLite
 * file (only a real database can prove the migration, constraints and
 * aggregates work). Follows `src/test/db-server.test.ts` conventions.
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

const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-analytics-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");
process.env["ANYCONSTRUCTOR_SECRET_KEY"] = "analytics-test-key";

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

describe("parseAnalyticsLine", () => {
  it("parses a message event with a numeric user id", () => {
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} {"kind":"message","user_id":42}`)).toEqual({
      kind: "message",
      userId: "42",
      command: null,
    });
  });

  it("parses command and callback events with their names", () => {
    expect(
      parseAnalyticsLine(`${ANALYTICS_MARKER} {"kind":"command","user_id":"7","command":"start"}`),
    ).toEqual({ kind: "command", userId: "7", command: "start" });
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} {"kind":"callback","command":"menu"}`)).toEqual({
      kind: "callback",
      userId: null,
      command: "menu",
    });
  });

  it("drops malformed JSON, unknown kinds and non-marker lines", () => {
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} {broken`)).toBeNull();
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} {"kind":"typing"}`)).toBeNull();
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER}`)).toBeNull();
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} "text"`)).toBeNull();
    expect(parseAnalyticsLine(`${ANALYTICS_MARKER} 42`)).toBeNull();
    expect(parseAnalyticsLine("just a normal bot log line")).toBeNull();
  });

  it("nulls blank user id and command fields", () => {
    expect(
      parseAnalyticsLine(`${ANALYTICS_MARKER} {"kind":"message","user_id":"  ","command":""}`),
    ).toEqual({ kind: "message", userId: null, command: null });
  });

  it("never carries message text out of the payload", () => {
    const event = parseAnalyticsLine(
      `${ANALYTICS_MARKER} {"kind":"message","user_id":5,"text":"secret hello"}`,
    );
    expect(event).toEqual({ kind: "message", userId: "5", command: null });
  });
});

describe("splitAnalyticsLines", () => {
  it("hides marker lines (even malformed ones) and keeps the rest visible", () => {
    const { visible, events } = splitAnalyticsLines([
      "Бот запущен",
      `${ANALYTICS_MARKER} {"kind":"message","user_id":1}`,
      `${ANALYTICS_MARKER} {broken`,
      "Ответ отправлен",
    ]);
    expect(visible).toEqual(["Бот запущен", "Ответ отправлен"]);
    expect(events).toEqual([{ kind: "message", userId: "1", command: null }]);
    expect(isAnalyticsLine(`  ${ANALYTICS_MARKER} {}`)).toBe(true);
  });
});

describe("bot analytics storage", () => {
  it("aggregates all-time totals, unique users, top commands and daily bars", () => {
    const user = db.createUser("analytics-owner@example.test", "owner-password", "Owner");
    const bot = db.createBot(user.id, "Analytics bot", "telegram");
    const now = new Date().toISOString();
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const today = now.slice(0, 10);

    db.recordBotAnalyticsEvent(
      bot.id,
      { kind: "message", userId: "111", command: null },
      threeDaysAgo,
    );
    db.recordBotAnalyticsEvent(
      bot.id,
      { kind: "command", userId: "111", command: "start" },
      threeDaysAgo,
    );
    db.recordBotAnalyticsEvent(bot.id, { kind: "message", userId: "222", command: null }, now);
    db.recordBotAnalyticsEvent(bot.id, { kind: "callback", userId: "222", command: "menu" }, now);
    db.recordBotAnalyticsEvent(bot.id, { kind: "command", userId: "333", command: "start" }, now);

    const summary = db.getBotAnalyticsSummary(bot.id);
    expect(summary.totalEvents).toBe(5);
    expect(summary.totalMessages).toBe(2);
    expect(summary.totalUsers).toBe(3);
    expect(summary.totalCommands).toBe(2);
    expect(summary.totalCallbacks).toBe(1);
    expect(summary.firstEventAt).toBe(threeDaysAgo);
    expect(summary.lastEventAt).toBe(now);
    expect(summary.topCommands).toEqual([
      { kind: "command", command: "start", count: 2 },
      { kind: "callback", command: "menu", count: 1 },
    ]);
    expect(summary.daily).toHaveLength(7);
    expect(summary.daily[6]).toEqual({ date: today, count: 3 });
    const threeDaysAgoEntry = summary.daily.find((d) => d.date === threeDaysAgo.slice(0, 10));
    expect(threeDaysAgoEntry?.count).toBe(2);
    expect(summary.daily.filter((d) => d.count === 0)).toHaveLength(5);

    const other = db.createBot(user.id, "Empty bot", "telegram");
    const empty = db.getBotAnalyticsSummary(other.id);
    expect(empty.totalEvents).toBe(0);
    expect(empty.totalUsers).toBe(0);
    expect(empty.topCommands).toEqual([]);
    expect(empty.firstEventAt).toBeNull();
    expect(empty.daily).toHaveLength(7);
  });

  it("scopes counters, top commands and daily bars to the selected period", () => {
    const user = db.createUser("analytics-period@example.test", "owner-password", "Owner");
    const bot = db.createBot(user.id, "Period bot", "telegram");
    const now = new Date().toISOString();
    const twentyDaysAgo = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const sixtyDaysAgo = new Date(Date.now() - 60 * 86_400_000).toISOString();

    db.recordBotAnalyticsEvent(bot.id, { kind: "message", userId: "1", command: null }, now);
    db.recordBotAnalyticsEvent(
      bot.id,
      { kind: "command", userId: "2", command: "old" },
      twentyDaysAgo,
    );
    db.recordBotAnalyticsEvent(
      bot.id,
      { kind: "command", userId: "3", command: "ancient" },
      sixtyDaysAgo,
    );

    const week = db.getBotAnalyticsSummary(bot.id, 7);
    expect(week.daily).toHaveLength(7);
    expect(week.totalEvents).toBe(1);
    expect(week.totalUsers).toBe(1);
    expect(week.topCommands).toEqual([]);
    expect(week.firstEventAt).toBe(sixtyDaysAgo);
    expect(week.lastEventAt).toBe(now);

    const month = db.getBotAnalyticsSummary(bot.id, 30);
    expect(month.daily).toHaveLength(30);
    expect(month.totalEvents).toBe(2);
    expect(month.totalUsers).toBe(2);
    expect(month.totalCommands).toBe(1);
    expect(month.topCommands).toEqual([{ kind: "command", command: "old", count: 1 }]);
    expect(month.daily.find((d) => d.date === twentyDaysAgo.slice(0, 10))?.count).toBe(1);

    const quarter = db.getBotAnalyticsSummary(bot.id, 90);
    expect(quarter.daily).toHaveLength(90);
    expect(quarter.totalEvents).toBe(3);
    expect(quarter.totalUsers).toBe(3);
    expect(quarter.topCommands).toEqual([
      { kind: "command", command: "ancient", count: 1 },
      { kind: "command", command: "old", count: 1 },
    ]);
  });
});
