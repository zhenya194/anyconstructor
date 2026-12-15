import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createLogger,
  logger,
  serializeLogValue,
  setErrorTracker,
  type LogEntry,
} from "@/lib/logger";

let output: Array<{ level: string; args: unknown[] }>;

function captureConsole() {
  output = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      output.push({ level, args });
    });
  }
}

/** Server mode = no `window`; production SSR writes one JSON line per record. */
function useServerMode() {
  vi.stubGlobal("window", undefined);
}

beforeEach(() => {
  captureConsole();
  setErrorTracker(null);
  delete process.env["LOG_LEVEL"];
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setErrorTracker(null);
  delete process.env["LOG_LEVEL"];
});

describe("logger (server)", () => {
  beforeEach(useServerMode);

  it("writes one JSON line per entry with time, level, message and fields", () => {
    logger.info("Server started", { port: 8080 });

    expect(output).toHaveLength(1);
    expect(output[0]!.level).toBe("log");
    const line = output[0]!.args[0];
    expect(typeof line).toBe("string");
    const entry = JSON.parse(line as string) as LogEntry;
    expect(entry.level).toBe("info");
    expect(entry.msg).toBe("Server started");
    expect(entry["port"]).toBe(8080);
    expect(Number.isNaN(Date.parse(entry.time))).toBe(false);
  });

  it("routes warn, error and debug records to the matching console methods", () => {
    process.env["LOG_LEVEL"] = "debug";
    logger.warn("Careful");
    logger.error("Broken");
    logger.debug("Detail");

    expect(output.map((item) => item.level)).toEqual(["warn", "error", "debug"]);
    expect(JSON.parse(output[1]!.args[0] as string).level).toBe("error");
  });

  it("merges child context and lets call fields override it", () => {
    const child = createLogger({ component: "hosting", botId: "b1" });
    child.info("Started", { botId: "b2", pid: 42 });

    const entry = JSON.parse(output[0]!.args[0] as string) as LogEntry;
    expect(entry["component"]).toBe("hosting");
    expect(entry["botId"]).toBe("b2");
    expect(entry["pid"]).toBe(42);
  });

  it("expands errors into name, message, stack, status and cause chain", () => {
    const cause = new Error("connection reset");
    const error = Object.assign(new Error("request failed", { cause }), { status: 502 });
    logger.error("Upstream failed", { err: error, model: "m" });

    const entry = JSON.parse(output[0]!.args[0] as string) as LogEntry;
    const err = entry["err"] as Record<string, unknown>;
    expect(err["name"]).toBe("Error");
    expect(err["message"]).toBe("request failed");
    expect(err["stack"]).toEqual(expect.stringContaining("request failed"));
    expect(err["status"]).toBe(502);
    expect((err["cause"] as Record<string, unknown>)["message"]).toBe("connection reset");
  });

  it("serializes non-error values safely, including cycles and bigints", () => {
    const circular: Record<string, unknown> = { name: "loop" };
    circular["self"] = circular;
    logger.info("Snapshot", { circular, big: 10n, when: new Date("2026-01-02T03:04:05.000Z") });

    const entry = JSON.parse(output[0]!.args[0] as string) as LogEntry;
    expect((entry["circular"] as Record<string, unknown>)["self"]).toBe("[Circular]");
    expect(entry["big"]).toBe("10");
    expect(entry["when"]).toBe("2026-01-02T03:04:05.000Z");
  });

  it("serializes arrays recursively", () => {
    logger.info("List", { items: [1, "two", { nested: 3n }] });

    const entry = JSON.parse(output[0]!.args[0] as string) as LogEntry;
    expect(entry["items"]).toEqual([1, "two", { nested: "3" }]);
  });

  it("falls back to the core fields when an entry cannot be stringified", () => {
    const spy = vi.spyOn(JSON, "stringify").mockImplementationOnce(() => {
      throw new Error("unserializable");
    });
    logger.info("Still logged");
    spy.mockRestore();

    expect(output).toHaveLength(1);
    expect(JSON.parse(output[0]!.args[0] as string)).toEqual({
      time: expect.any(String),
      level: "info",
      msg: "Still logged",
    });
  });

  it("drops records below LOG_LEVEL", () => {
    process.env["LOG_LEVEL"] = "warn";
    logger.debug("hidden");
    logger.info("hidden");
    logger.warn("shown");

    expect(output).toHaveLength(1);
    expect(output[0]!.level).toBe("warn");
  });

  it("sends only error records to the external tracker and swallows its failures", () => {
    const tracker = vi.fn(() => {
      throw new Error("tracker down");
    });
    setErrorTracker(tracker);

    expect(() => logger.info("fine")).not.toThrow();
    expect(() => logger.error("broken", { err: new Error("boom") })).not.toThrow();

    expect(tracker).toHaveBeenCalledTimes(1);
    expect((tracker.mock.calls[0] as unknown as [LogEntry])[0]).toMatchObject({
      level: "error",
      msg: "broken",
    });
  });
});

describe("logger (browser)", () => {
  it("passes structured fields as a second console argument", () => {
    const child = createLogger({ component: "app" });
    child.error("Route error boundary caught an error", { err: new Error("kaboom") });

    expect(output).toHaveLength(1);
    expect(output[0]!.level).toBe("error");
    expect(output[0]!.args[0]).toBe("[error] Route error boundary caught an error");
    expect(output[0]!.args[1]).toMatchObject({
      component: "app",
      err: { name: "Error", message: "kaboom" },
    });
  });

  it("omits the fields argument when there is no context", () => {
    logger.info("Hello");
    expect(output[0]!.args).toEqual(["[info] Hello"]);
  });

  it("serializes null, functions and values deeper than the limit", () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let i = 0; i < 10; i += 1) {
      const next: Record<string, unknown> = {};
      cursor["next"] = next;
      cursor = next;
    }
    function named() {
      return 1;
    }
    logger.info("values", {
      nothing: serializeLogValue(null),
      missing: serializeLogValue(undefined),
      fn: serializeLogValue(named),
      deep: serializeLogValue(deep),
    });
    expect(output[0]!.args[1]).toMatchObject({
      nothing: null,
      fn: "[Function named]",
    });
    expect(JSON.stringify(output[0]!.args[1])).toContain("[MaxDepth]");
  });
});

describe("logger remaining branches", () => {
  it("serializes anonymous functions, stackless errors and deep cause chains", () => {
    expect(serializeLogValue(function () {})).toBe("[Function anonymous]");
    const stackless = new Error("no stack");
    stackless.stack = "";
    expect(serializeLogValue(stackless)).toEqual({ name: "Error", message: "no stack" });

    let deep = new Error("leaf");
    for (let i = 0; i < 7; i++) deep = new Error(`level ${i}`, { cause: deep });
    const serialized = serializeLogValue(deep) as Record<string, unknown>;
    let node: Record<string, unknown> = serialized;
    for (let i = 0; i < 5; i++) node = node["cause"] as Record<string, unknown>;
    expect(node["cause"]).toBe("[MaxDepth]");
  });

  it("logs debug in browser mode and tolerates a missing process", () => {
    vi.stubGlobal("window", {});
    process.env["LOG_LEVEL"] = "debug";
    logger.debug("browser detail");
    expect(output.map((item) => item.level)).toEqual(["debug"]);

    vi.stubGlobal("process", undefined);
    logger.info("no process");
    expect(output.map((item) => item.level)).toEqual(["debug", "log"]);
  });
});
