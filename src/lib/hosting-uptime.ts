/**
 * Pure uptime-history helpers shared by the database layer and the journal UI.
 * A sample is a point-in-time status snapshot of a hosted bot; it stays in
 * effect until the next sample (or "now" for the newest one).
 */
import type { HostingStatus } from "./hosting";

/** Minimum gap between two identical snapshots, so a long run stays bounded. */
export const HOSTING_SAMPLE_INTERVAL_MS = 60_000;
/** Snapshots older than this are pruned; also the longest chart range. */
export const HOSTING_SAMPLE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export type HostingSample = {
  status: HostingStatus;
  healthOk: boolean | null;
  createdAt: string;
};

export type UptimeRange = "24h" | "7d";
export type UptimeLevel = "up" | "degraded" | "down" | "unknown";

export type UptimeBucket = {
  start: number;
  end: number;
  level: UptimeLevel;
  covered: boolean;
};

export type UptimeSummary = {
  buckets: UptimeBucket[];
  /** Healthy share of the covered time, 0–100 (0 with no history). */
  uptimePercent: number;
  upMs: number;
  degradedMs: number;
  downMs: number;
  totalMs: number;
};

export const UPTIME_RANGES: Record<UptimeRange, { spanMs: number; buckets: number }> = {
  "24h": { spanMs: 24 * 60 * 60 * 1000, buckets: 24 },
  "7d": { spanMs: HOSTING_SAMPLE_RETENTION_MS, buckets: 28 },
};

/** Running with a passing (or not yet known) probe is up; a failing probe is degraded. */
export function sampleLevel(sample: {
  status: HostingStatus;
  healthOk: boolean | null;
}): Exclude<UptimeLevel, "unknown"> {
  if (sample.status !== "running") return "down";
  return sample.healthOk === false ? "degraded" : "up";
}

/**
 * Splits a time range into equal buckets, fills them from the sample timeline
 * and computes the healthy share of the covered time.
 */
export function buildUptimeSummary(
  samples: readonly HostingSample[],
  range: UptimeRange,
  now: number,
): UptimeSummary {
  const spec = UPTIME_RANGES[range];
  const windowStart = now - spec.spanMs;
  const width = spec.spanMs / spec.buckets;
  const parsed = samples
    .map((sample) => ({ ts: Date.parse(sample.createdAt), level: sampleLevel(sample) }))
    .filter((sample) => Number.isFinite(sample.ts))
    .sort((a, b) => a.ts - b.ts);

  const bucketMs = Array.from({ length: spec.buckets }, () => ({ up: 0, degraded: 0, down: 0 }));
  let upMs = 0;
  let degradedMs = 0;
  let downMs = 0;

  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i]!;
    const start = Math.max(current.ts, windowStart);
    const next = parsed[i + 1];
    const end = Math.min(next ? next.ts : now, now);
    if (end <= start) continue;

    let cursor = start;
    while (cursor < end) {
      const index = Math.min(
        spec.buckets - 1,
        Math.max(0, Math.floor((cursor - windowStart) / width)),
      );
      const bucketEnd = Math.min(end, windowStart + (index + 1) * width);
      const ms = bucketEnd - cursor;
      bucketMs[index]![current.level] += ms;
      if (current.level === "up") upMs += ms;
      else if (current.level === "degraded") degradedMs += ms;
      else downMs += ms;
      cursor = bucketEnd;
    }
  }

  const totalMs = upMs + degradedMs + downMs;
  const buckets: UptimeBucket[] = bucketMs.map((ms, index) => {
    const covered = ms.up + ms.degraded + ms.down > 0;
    let level: UptimeLevel = "unknown";
    if (covered) {
      if (ms.up >= ms.degraded && ms.up >= ms.down) level = "up";
      else if (ms.degraded >= ms.down) level = "degraded";
      else level = "down";
    }
    return {
      start: windowStart + index * width,
      end: windowStart + (index + 1) * width,
      level,
      covered,
    };
  });

  return {
    buckets,
    uptimePercent: totalMs > 0 ? (upMs / totalMs) * 100 : 0,
    upMs,
    degradedMs,
    downMs,
    totalMs,
  };
}
