// Structured application logging.
//
// Every record is one JSON object with a stable shape — `{ time, level, msg,
// ...context }` — so a log shipper (Loki, Vector, journald, CloudWatch) can
// parse it without regexes. Errors are expanded into `{ name, message, stack,
// cause }` instead of being stringified to "Error: ..." (or, for h3's HTTPError,
// to "HTTPError" with the detail lost).
//
// The module is isomorphic: on the server each entry is written as a single
// JSON line through the matching console method, in the browser the same fields
// are passed as a second argument so devtools/error trackers keep them
// structured. An optional external tracker can be registered with
// setErrorTracker (see error-tracker.server.ts for the Sentry-compatible one);
// it receives every error-level entry.

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

export type LogEntry = {
  time: string;
  level: LogLevel;
  msg: string;
} & LogFields;

/** External sink for error-level entries (Sentry, GlitchTip, a webhook, ...). */
export type ErrorTracker = (entry: LogEntry) => void;

const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const DEFAULT_LEVEL: LogLevel = "info";
const MAX_DEPTH = 5;

let errorTracker: ErrorTracker | null = null;

/**
 * Registers the external error sink. `null` disables it again. A failing
 * tracker never reaches the caller: tracking must not break request handling.
 */
export function setErrorTracker(tracker: ErrorTracker | null): void {
  errorTracker = tracker;
}

function configuredLevel(): LogLevel {
  const raw = typeof process === "undefined" ? undefined : process.env["LOG_LEVEL"];
  const level = raw?.trim().toLowerCase();
  return level === "debug" || level === "info" || level === "warn" || level === "error"
    ? level
    : DEFAULT_LEVEL;
}

function isServer(): boolean {
  return typeof window === "undefined";
}

/**
 * Converts a value into something JSON-safe while preserving Error detail.
 * Depth-limited and cycle-safe so a hostile/self-referential object can never
 * break logging itself.
 */
export function serializeLogValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (value instanceof Error) return serializeError(value, depth, seen);
  if (value === null || value === undefined) return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`;
  if (typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[MaxDepth]";
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => serializeLogValue(item, depth + 1, seen));
    }
    if (value instanceof Date) return value.toISOString();
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = serializeLogValue(item, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function serializeError(error: Error, depth = 0, seen = new WeakSet<object>()): LogFields {
  const out: LogFields = { name: error.name, message: error.message };
  if (error.stack) out["stack"] = error.stack;
  const status = (error as { status?: unknown; statusCode?: unknown }).status;
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  const code = status ?? statusCode;
  if (typeof code === "number") out["status"] = code;
  if (error.cause !== undefined) {
    out["cause"] =
      depth >= MAX_DEPTH ? "[MaxDepth]" : serializeLogValue(error.cause, depth + 1, seen);
  }
  return out;
}

function writeEntry(entry: LogEntry): void {
  if (isServer()) {
    let line: string;
    try {
      line = JSON.stringify(entry);
    } catch {
      line = JSON.stringify({ time: entry.time, level: entry.level, msg: entry.msg });
    }
    switch (entry.level) {
      case "error":
        console.error(line);
        break;
      case "warn":
        console.warn(line);
        break;
      case "debug":
        console.debug(line);
        break;
      default:
        console.log(line);
    }
  } else {
    const fields: LogFields = { ...entry };
    delete fields["time"];
    delete fields["level"];
    delete fields["msg"];
    const message = `[${entry.level}] ${entry.msg}`;
    const method =
      entry.level === "error"
        ? console.error
        : entry.level === "warn"
          ? console.warn
          : entry.level === "debug"
            ? console.debug
            : console.log;
    if (Object.keys(fields).length > 0) method(message, fields);
    else method(message);
  }

  if (entry.level !== "error" || !errorTracker) return;
  try {
    errorTracker(entry);
  } catch {
    // The tracker is best-effort: a broken sink must never break the app.
  }
}

function emit(level: LogLevel, message: string, fields: LogFields, base: LogFields): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[configuredLevel()]) return;

  const merged: LogFields = {};
  for (const [key, value] of Object.entries({ ...base, ...fields })) {
    merged[key] = serializeLogValue(value);
  }
  const entry: LogEntry = {
    ...merged,
    time: new Date().toISOString(),
    level,
    msg: message,
  };
  writeEntry(entry);
}

export type Logger = {
  debug: (message: string, fields?: LogFields) => void;
  info: (message: string, fields?: LogFields) => void;
  warn: (message: string, fields?: LogFields) => void;
  error: (message: string, fields?: LogFields) => void;
};

/**
 * Builds a logger with fields attached to every record (typically
 * `{ component: "hosting" }`). Fields passed to a call win over the base ones.
 */
export function createLogger(base: LogFields = {}): Logger {
  return {
    debug: (message, fields = {}) => emit("debug", message, fields, base),
    info: (message, fields = {}) => emit("info", message, fields, base),
    warn: (message, fields = {}) => emit("warn", message, fields, base),
    error: (message, fields = {}) => emit("error", message, fields, base),
  };
}

/** Root logger for code that has no natural component of its own. */
export const logger = createLogger();
