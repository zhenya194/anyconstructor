// Pure helpers for the hosted bots' service analytics lines.
//
// Generated Python bots print one service line per processed event:
//   __AC_ANALYTICS__ {"kind":"message","user_id":123,"command":"start"}
// The payload deliberately carries no message text — only the event kind, the
// platform user id and (for commands/callbacks) the trigger name. Hosting
// strips these lines from the user-visible log and persists the events.

export const ANALYTICS_MARKER = "__AC_ANALYTICS__";

export type BotAnalyticsKind = "message" | "command" | "callback";

export type BotAnalyticsEventInput = {
  kind: BotAnalyticsKind;
  userId: string | null;
  command: string | null;
};

export type BotAnalyticsTopCommand = {
  kind: BotAnalyticsKind;
  command: string;
  count: number;
};

export type BotAnalyticsDaily = {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  count: number;
};

/** Supported activity periods, in days. */
export const ANALYTICS_PERIODS = [7, 30, 90] as const;

export type BotAnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

export function isAnalyticsPeriod(value: unknown): value is BotAnalyticsPeriod {
  return typeof value === "number" && (ANALYTICS_PERIODS as readonly number[]).includes(value);
}

/** Period summary shown in the editor's Analytics panel. */
export type BotAnalyticsSummary = {
  totalEvents: number;
  totalMessages: number;
  totalUsers: number;
  totalCommands: number;
  totalCallbacks: number;
  topCommands: BotAnalyticsTopCommand[];
  /** Last N UTC days (today included), oldest first, zero days included. */
  daily: BotAnalyticsDaily[];
  firstEventAt: string | null;
  lastEventAt: string | null;
};

const KINDS: ReadonlySet<string> = new Set(["message", "command", "callback"]);

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, maxLength);
  return text.length > 0 ? text : null;
}

/** True when the line is (meant to be) an analytics service line, valid or not. */
export function isAnalyticsLine(line: string): boolean {
  return line.trimStart().startsWith(ANALYTICS_MARKER);
}

/**
 * Parses one service line into an event; null for non-marker lines, malformed
 * JSON and unknown kinds. Extra payload fields (e.g. a stray `text`) are
 * ignored — message text must never reach the analytics store.
 */
export function parseAnalyticsLine(line: string): BotAnalyticsEventInput | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith(ANALYTICS_MARKER)) return null;
  const payload = trimmed.slice(ANALYTICS_MARKER.length).trim();
  if (!payload) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const kind = record["kind"];
  if (typeof kind !== "string" || !KINDS.has(kind)) return null;
  return {
    kind: kind as BotAnalyticsKind,
    userId: cleanText(record["user_id"], 128),
    command: cleanText(record["command"], 200),
  };
}

/**
 * Splits raw bot output lines into the ones the user may see and the parsed
 * analytics events. Marker lines are always hidden, even when malformed, so
 * a corrupt event never leaks the service format into the hosting log.
 */
export function splitAnalyticsLines(lines: string[]): {
  visible: string[];
  events: BotAnalyticsEventInput[];
} {
  const visible: string[] = [];
  const events: BotAnalyticsEventInput[] = [];
  for (const line of lines) {
    if (isAnalyticsLine(line)) {
      const event = parseAnalyticsLine(line);
      if (event) events.push(event);
    } else {
      visible.push(line);
    }
  }
  return { visible, events };
}
