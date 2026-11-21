import { describe, expect, it } from "vitest";

import { countLogLevels, parseJournalLog } from "@/lib/journal/logs";

describe("parseJournalLog", () => {
  it("strips ISO timestamps and detects severity", () => {
    const lines = parseJournalLog(
      [
        '[2026-11-21T10:00:00.000Z] Starting telegram bot "Shop"',
        "[2026-11-21T10:00:01.000Z] ERROR: polling failed",
        "[2026-11-21T10:00:02.000Z] WARNING: rate limit is low",
        "plain bot output",
      ].join("\n"),
    );

    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({
      text: 'Starting telegram bot "Shop"',
      level: "info",
      timestamp: "2026-11-21T10:00:00.000Z",
    });
    expect(lines[1]?.level).toBe("error");
    expect(lines[2]?.level).toBe("warn");
    expect(lines[3]).toMatchObject({ text: "plain bot output", timestamp: null });
  });

  it("ignores blank lines and handles empty input", () => {
    expect(parseJournalLog("")).toEqual([]);
    expect(parseJournalLog("\n  \n")).toEqual([]);
  });

  it("treats Python tracebacks as errors", () => {
    const lines = parseJournalLog("Traceback (most recent call last):\nValueError: bad token");
    expect(lines.map((line) => line.level)).toEqual(["error", "error"]);
  });

  it("counts levels for the journal summary", () => {
    const lines = parseJournalLog("ok\nERROR: x\nWARNING: y\nDEBUG: z");
    expect(countLogLevels(lines)).toEqual({ errors: 1, warnings: 1, info: 2 });
  });
});
