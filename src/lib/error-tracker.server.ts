// Optional external error tracking for the server process.
//
// Enabled purely by configuration: set SENTRY_DSN to a Sentry- or
// GlitchTip-compatible DSN and every error-level structured log entry is also
// sent to that project. Nothing is bundled or required when the variable is
// unset — the transport is a plain fetch of the Sentry envelope protocol, so the
// app does not depend on a vendor SDK.
import { randomUUID } from "node:crypto";

import { logger, setErrorTracker, type ErrorTracker, type LogEntry } from "./logger";

const TIMEOUT_MS = 5_000;
const CLIENT_NAME = "botforge/1.0";

export type SentryDsn = {
  /** Envelope ingestion URL, e.g. https://sentry.example.com/api/42/envelope/ */
  endpoint: string;
  publicKey: string;
  projectId: string;
};

/** Parses `https://<key>@host/<projectId>` (an optional path prefix is kept). */
export function parseSentryDsn(raw: string | null | undefined): SentryDsn | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const publicKey = decodeURIComponent(url.username);
  const segments = url.pathname.split("/").filter(Boolean);
  const projectId = segments.pop();
  if (!publicKey || !projectId) return null;
  const prefix = segments.length > 0 ? `/${segments.join("/")}` : "";
  return {
    endpoint: `${url.origin}${prefix}/api/${projectId}/envelope/`,
    publicKey,
    projectId,
  };
}

function numericTimestamp(entry: LogEntry, fallback: Date): number {
  const parsed = Date.parse(entry.time);
  const millis = Number.isNaN(parsed) ? fallback.getTime() : parsed;
  return Math.round(millis / 1000);
}

/**
 * Serializes an entry as a Sentry envelope: a header line, an item header line
 * and the event JSON. Kept pure so the wire format is covered by unit tests.
 */
export function buildSentryEnvelope(
  entry: LogEntry,
  now: Date = new Date(),
): { eventId: string; body: string } {
  const eventId = randomUUID().replace(/-/g, "");
  const error = entry["err"] ?? entry["error"];
  const exception =
    error &&
    typeof error === "object" &&
    typeof (error as { message?: unknown }).message === "string"
      ? {
          values: [
            {
              type:
                typeof (error as { name?: unknown }).name === "string"
                  ? (error as { name: string }).name
                  : "Error",
              value: (error as { message: string }).message,
            },
          ],
        }
      : undefined;

  const event = {
    event_id: eventId,
    timestamp: numericTimestamp(entry, now),
    platform: "node",
    level: "error",
    logger: typeof entry["component"] === "string" ? entry["component"] : "botforge",
    environment: process.env["NODE_ENV"] ?? "development",
    message: entry.msg,
    exception,
    tags: typeof entry["component"] === "string" ? { component: entry["component"] } : undefined,
    extra: entry,
  };

  const body = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event", content_type: "application/json" }),
    JSON.stringify(event),
  ].join("\n");
  return { eventId, body };
}

export type SentryTrackerOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

/** Builds a tracker that POSTs each error entry to the DSN's envelope endpoint. */
export function createSentryTracker(
  dsn: SentryDsn,
  options: SentryTrackerOptions = {},
): ErrorTracker {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  return (entry) => {
    let body: string;
    try {
      ({ body } = buildSentryEnvelope(entry, now()));
    } catch {
      return;
    }
    const signal =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(TIMEOUT_MS)
        : undefined;
    const init: RequestInit = {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=${CLIENT_NAME}`,
      },
      body,
    };
    if (signal) init.signal = signal;
    try {
      void Promise.resolve(fetchImpl(dsn.endpoint, init)).catch(() => {});
    } catch {
      // Fire-and-forget: a failed report must never affect the caller.
    }
  };
}

/**
 * Registers the Sentry-compatible tracker when SENTRY_DSN is set.
 * Returns true when tracking is active. Safe to call more than once.
 */
export function startErrorTracker(rawDsn: string | undefined = process.env["SENTRY_DSN"]): boolean {
  if (!rawDsn?.trim()) return false;
  const dsn = parseSentryDsn(rawDsn);
  if (!dsn) {
    logger.warn("Ignoring malformed SENTRY_DSN; external error tracking is disabled");
    return false;
  }
  setErrorTracker(createSentryTracker(dsn));
  logger.info("External error tracking enabled", { provider: "sentry", project: dsn.projectId });
  return true;
}
