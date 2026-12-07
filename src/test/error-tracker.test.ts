import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildSentryEnvelope,
  createSentryTracker,
  parseSentryDsn,
  startErrorTracker,
} from "@/lib/error-tracker.server";
import { logger, setErrorTracker, type LogEntry } from "@/lib/logger";

const DSN = "https://public-key@errors.example.com/42";

function logEntry(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    time: "2026-01-02T03:04:05.000Z",
    level: "error",
    msg: "Request failed",
    component: "server",
    err: { name: "Error", message: "boom", stack: "Error: boom\n    at x" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  setErrorTracker(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setErrorTracker(null);
});

describe("parseSentryDsn", () => {
  it("derives the envelope endpoint and public key", () => {
    expect(parseSentryDsn(DSN)).toEqual({
      endpoint: "https://errors.example.com/api/42/envelope/",
      publicKey: "public-key",
      projectId: "42",
    });
  });

  it("keeps an optional self-hosted path prefix", () => {
    expect(parseSentryDsn("https://key@sentry.example.com/sentry/7")?.endpoint).toBe(
      "https://sentry.example.com/sentry/api/7/envelope/",
    );
  });

  it("rejects missing, malformed and keyless DSNs", () => {
    expect(parseSentryDsn(undefined)).toBeNull();
    expect(parseSentryDsn("   ")).toBeNull();
    expect(parseSentryDsn("not a url")).toBeNull();
    expect(parseSentryDsn("ftp://key@example.com/1")).toBeNull();
    expect(parseSentryDsn("https://example.com/1")).toBeNull();
    expect(parseSentryDsn("https://key@example.com/")).toBeNull();
  });
});

describe("buildSentryEnvelope", () => {
  it("writes the envelope header, item header and event", () => {
    const { eventId, body } = buildSentryEnvelope(logEntry(), new Date("2026-01-02T03:04:05.000Z"));
    const [header, item, event] = body.split("\n").map((line) => JSON.parse(line));

    expect(eventId).toMatch(/^[0-9a-f]{32}$/);
    expect(header).toMatchObject({ event_id: eventId });
    expect(item).toEqual({ type: "event", content_type: "application/json" });
    expect(event).toMatchObject({
      event_id: eventId,
      platform: "node",
      level: "error",
      logger: "server",
      message: "Request failed",
      environment: process.env["NODE_ENV"] ?? "development",
      tags: { component: "server" },
    });
    expect(event.timestamp).toBe(Date.parse("2026-01-02T03:04:05.000Z") / 1000);
    expect(event.exception.values[0]).toMatchObject({ type: "Error", value: "boom" });
    expect(event.extra.component).toBe("server");
  });

  it("omits the exception block when the entry has no error object", () => {
    const event = JSON.parse(
      buildSentryEnvelope(logEntry({ err: undefined, component: undefined })).body.split("\n")[2]!,
    ) as Record<string, unknown>;
    expect(event["exception"]).toBeUndefined();
    expect(event["logger"]).toBe("botforge");
  });
});

describe("Sentry tracker", () => {
  it("posts an envelope with the Sentry auth header", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 200 }));
    const tracker = createSentryTracker(parseSentryDsn(DSN)!, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    tracker(logEntry());
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("https://errors.example.com/api/42/envelope/");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["x-sentry-auth"]).toContain(
      "sentry_key=public-key",
    );
    expect(String(init.body).split("\n")).toHaveLength(3);
  });

  it("never throws or rejects when the transport fails", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    const tracker = createSentryTracker(parseSentryDsn(DSN)!, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(() => tracker(logEntry())).not.toThrow();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});

describe("startErrorTracker", () => {
  it("registers a tracker so errors reach the configured project", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(startErrorTracker(DSN)).toBe(true);
    logger.error("boom", { err: new Error("bad") });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("stays disabled without a DSN", () => {
    expect(startErrorTracker(undefined)).toBe(false);
    expect(startErrorTracker("  ")).toBe(false);
  });

  it("warns and stays disabled for a malformed DSN", () => {
    expect(startErrorTracker("nope")).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("malformed SENTRY_DSN"));
  });
});
