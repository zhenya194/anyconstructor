/** Severity levels recognised in the hosted bot's stdout/stderr log. */
export type JournalLogLevel = "error" | "warn" | "info" | "debug";

export type JournalLogLine = {
  id: string;
  /** Log line without its leading ISO timestamp, ready for display. */
  text: string;
  level: JournalLogLevel;
  /** ISO timestamp when the app wrote the line, null for the bot's own output. */
  timestamp: string | null;
};

const TIMESTAMP_RE = /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\]\s*/;
const ERROR_RE = /\b(error|exception|traceback|fatal|critical|failed|failure|err!)\b/i;
const WARN_RE = /\b(warn|warning|deprecated)\b/i;
const DEBUG_RE = /\b(debug|verbose)\b/i;

function levelOf(text: string): JournalLogLevel {
  if (ERROR_RE.test(text)) return "error";
  if (WARN_RE.test(text)) return "warn";
  if (DEBUG_RE.test(text)) return "debug";
  return "info";
}

/**
 * Splits raw hosting log text into displayable lines with a severity. Empty
 * lines are dropped; the order matches the process output.
 */
export function parseJournalLog(raw: string): JournalLogLine[] {
  if (!raw) return [];
  const lines: JournalLogLine[] = [];
  let inTraceback = false;
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trimEnd();
    if (!trimmed.trim()) {
      // Python separates tracebacks from the next log record with a blank line.
      inTraceback = false;
      continue;
    }
    const match = TIMESTAMP_RE.exec(trimmed);
    const text = match ? trimmed.slice(match[0].length) : trimmed.trimStart();
    const startsTraceback = /^Traceback \(most recent call last\)/.test(text);
    const level = startsTraceback || inTraceback ? "error" : levelOf(text);
    if (startsTraceback) inTraceback = true;
    lines.push({
      id: `l:${lines.length}`,
      text,
      level,
      timestamp: match?.[1] ?? null,
    });
  }
  return lines;
}

export function countLogLevels(lines: JournalLogLine[]): {
  errors: number;
  warnings: number;
  info: number;
} {
  let errors = 0;
  let warnings = 0;
  let info = 0;
  for (const line of lines) {
    if (line.level === "error") errors++;
    else if (line.level === "warn") warnings++;
    else info++;
  }
  return { errors, warnings, info };
}
