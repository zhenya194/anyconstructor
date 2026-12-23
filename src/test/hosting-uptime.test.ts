import { describe, expect, it } from "vitest";
import {
  buildUptimeSummary,
  sampleLevel,
  UPTIME_RANGES,
  type HostingSample,
} from "@/lib/hosting-uptime";

const NOW = Date.parse("2026-01-08T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

function at(
  msAgo: number,
  status: HostingSample["status"],
  healthOk: boolean | null = null,
): HostingSample {
  return { status, healthOk, createdAt: new Date(NOW - msAgo).toISOString() };
}

describe("sampleLevel", () => {
  it("maps runtime statuses and health to chart levels", () => {
    expect(sampleLevel({ status: "running", healthOk: true })).toBe("up");
    expect(sampleLevel({ status: "running", healthOk: null })).toBe("up");
    expect(sampleLevel({ status: "running", healthOk: false })).toBe("degraded");
    expect(sampleLevel({ status: "stopped", healthOk: true })).toBe("down");
    expect(sampleLevel({ status: "starting", healthOk: null })).toBe("down");
    expect(sampleLevel({ status: "error", healthOk: null })).toBe("down");
  });
});

describe("buildUptimeSummary", () => {
  it("returns an unknown chart without history", () => {
    const summary = buildUptimeSummary([], "24h", NOW);
    expect(summary.buckets).toHaveLength(UPTIME_RANGES["24h"].buckets);
    expect(summary.buckets.every((bucket) => bucket.level === "unknown" && !bucket.covered)).toBe(
      true,
    );
    expect(summary.uptimePercent).toBe(0);
    expect(summary.totalMs).toBe(0);
  });

  it("computes uptime, degraded and down time across buckets", () => {
    const samples: HostingSample[] = [
      at(12 * HOUR, "running", true),
      at(8 * HOUR, "stopped"),
      at(4 * HOUR, "running", false),
      at(1 * HOUR, "running", true),
    ];
    const summary = buildUptimeSummary(samples, "24h", NOW);
    // up: 4h + 1h, down: 4h, degraded: 3h — 12h covered out of 24h.
    expect(summary.upMs).toBe(5 * HOUR);
    expect(summary.downMs).toBe(4 * HOUR);
    expect(summary.degradedMs).toBe(3 * HOUR);
    expect(summary.totalMs).toBe(12 * HOUR);
    expect(summary.uptimePercent).toBeCloseTo((5 / 12) * 100);
    expect(summary.buckets).toHaveLength(24);
    expect(summary.buckets.filter((bucket) => bucket.covered)).toHaveLength(12);
    expect(summary.buckets[0]!.level).toBe("unknown");
    expect(summary.buckets[12]!.level).toBe("up");
    expect(summary.buckets[23]!.level).toBe("up");
  });

  it("ignores invalid timestamps and samples before the window start", () => {
    const samples: HostingSample[] = [
      { status: "running", healthOk: true, createdAt: "not-a-date" },
      at(48 * HOUR, "running", true),
      at(10 * HOUR, "stopped"),
    ];
    const summary = buildUptimeSummary(samples, "24h", NOW);
    // The pre-window running sample covers window start..10h ago; stopped covers the rest.
    expect(summary.upMs).toBe(14 * HOUR);
    expect(summary.downMs).toBe(10 * HOUR);
    expect(summary.uptimePercent).toBeCloseTo((14 / 24) * 100);
  });

  it("uses 28 six-hour buckets for the 7-day range", () => {
    const summary = buildUptimeSummary([at(1 * HOUR, "running", true)], "7d", NOW);
    expect(summary.buckets).toHaveLength(28);
    expect(summary.buckets[27]!.level).toBe("up");
    expect(summary.buckets[0]!.level).toBe("unknown");
  });

  it("prefers the longest state in a bucket and breaks ties up, then degraded, then down", () => {
    const dominant = buildUptimeSummary(
      [at(60 * MIN, "running", true), at(45 * MIN, "running", false), at(20 * MIN, "error")],
      "24h",
      NOW,
    );
    // Bucket 23 (now-1h..now): up 15m, degraded 25m, down 20m.
    expect(dominant.buckets[23]!.level).toBe("degraded");

    const upTie = buildUptimeSummary(
      [
        at(120 * MIN, "running", true),
        at(90 * MIN, "running", false),
        at(60 * MIN, "running", true),
      ],
      "24h",
      NOW,
    );
    // Bucket 22 (now-2h..now-1h): 30m up vs 30m degraded -> up wins the tie.
    expect(upTie.buckets[22]!.level).toBe("up");

    const degradedTie = buildUptimeSummary(
      [at(120 * MIN, "running", false), at(90 * MIN, "stopped"), at(60 * MIN, "running", true)],
      "24h",
      NOW,
    );
    // Bucket 22: 30m degraded vs 30m down -> degraded wins the tie.
    expect(degradedTie.buckets[22]!.level).toBe("degraded");
  });
});
