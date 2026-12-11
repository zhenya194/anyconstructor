import { describe, expect, it } from "vitest";

import {
  normalizeBroadcastColumn,
  normalizeMessageSchedule,
  parseFlow,
  secondsUntilSchedule,
} from "@/lib/flow";

const block = (raw: Record<string, unknown>) =>
  (parseFlow({ commands: [{ id: "c1", trigger: "message", name: "x", blocks: [raw] }] })
    .commands[0]!.blocks[0] ?? null) as Record<string, unknown> | null;

describe("message schedule/broadcast normalization", () => {
  it("leaves old flows untouched (no recipients/schedule keys)", () => {
    expect(block({ type: "message", text: "hi" })).toEqual({
      id: expect.any(String),
      type: "message",
      text: "hi",
    });
  });

  it("keeps a valid daily schedule and broadcast recipients", () => {
    expect(
      block({
        type: "message",
        text: "hi",
        recipients: "all",
        broadcastTable: "users",
        broadcastColumn: "tg_id",
        schedule: { kind: "daily", time: "09:00" },
      }),
    ).toMatchObject({
      recipients: "all",
      broadcastTable: "users",
      broadcastColumn: "tg_id",
      schedule: { kind: "daily", time: "09:00" },
    });
  });

  it("drops unknown recipients/schedule kinds and clamps values", () => {
    const b = block({
      type: "message",
      text: "hi",
      recipients: "everyone?",
      schedule: { kind: "hourly", time: "99:99" },
    });
    expect(b).not.toHaveProperty("recipients");
    expect(b).not.toHaveProperty("schedule");

    expect(normalizeMessageSchedule({ kind: "weekly", weekday: 99, time: "25:00" })).toEqual({
      kind: "weekly",
      weekday: 6,
      time: "09:00",
    });
    expect(normalizeMessageSchedule({ kind: "weekly", weekday: -3, time: "23:59" })).toEqual({
      kind: "weekly",
      weekday: 0,
      time: "23:59",
    });
    expect(normalizeMessageSchedule({ kind: "interval", everyMinutes: 0 })).toEqual({
      kind: "interval",
      everyMinutes: 1,
    });
    expect(normalizeMessageSchedule({ kind: "interval", everyMinutes: 999999 })).toEqual({
      kind: "interval",
      everyMinutes: 10080,
    });
    expect(normalizeMessageSchedule(null)).toBeUndefined();
    expect(normalizeMessageSchedule("daily")).toBeUndefined();
  });

  it("normalizes the broadcast column as a capped identifier", () => {
    expect(normalizeBroadcastColumn("tg id!")).toBe("tgid");
    expect(normalizeBroadcastColumn("9lives")).toBe("_9lives");
    expect(normalizeBroadcastColumn("x".repeat(50))).toHaveLength(32);
  });
});

describe("secondsUntilSchedule", () => {
  // 2026-12-11 is a Friday (JS getDay() === 5, Python weekday() === 4).
  const fridayMorning = new Date(2026, 11, 11, 8, 0, 0);

  it("counts seconds to today's daily time, or tomorrow's when it has passed", () => {
    expect(secondsUntilSchedule({ kind: "daily", time: "09:00" }, fridayMorning)).toBe(3600);
    const after = new Date(2026, 11, 11, 10, 0, 0);
    expect(secondsUntilSchedule({ kind: "daily", time: "09:00" }, after)).toBe(23 * 3600);
  });

  it("counts seconds to the next weekly weekday with Monday = 0", () => {
    // Friday 08:00 -> next Monday 09:00 is 3 days + 1 hour.
    expect(secondsUntilSchedule({ kind: "weekly", weekday: 0, time: "09:00" }, fridayMorning)).toBe(
      3 * 86400 + 3600,
    );
    // Same weekday but the time already passed -> a week later.
    const fridayLate = new Date(2026, 11, 11, 10, 0, 0);
    expect(secondsUntilSchedule({ kind: "weekly", weekday: 4, time: "09:00" }, fridayLate)).toBe(
      7 * 86400 - 3600,
    );
    // Same weekday, time still ahead -> today.
    expect(secondsUntilSchedule({ kind: "weekly", weekday: 4, time: "12:00" }, fridayMorning)).toBe(
      4 * 3600,
    );
  });

  it("returns null for interval schedules and invalid times", () => {
    expect(secondsUntilSchedule({ kind: "interval", everyMinutes: 60 }, fridayMorning)).toBeNull();
    expect(secondsUntilSchedule({ kind: "daily", time: "nope" }, fridayMorning)).toBeNull();
  });
});
