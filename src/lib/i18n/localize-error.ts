import { parseAppError } from "../errors";
import { createLogger } from "../logger";
import type { Translation } from "./types";

const log = createLogger({ component: "i18n" });

/**
 * Maps a server-function error to a localized, user-safe message.
 * Anything not produced via `appError()` (network failures, bugs) collapses
 * to a generic message instead of leaking raw internals to the toast.
 */
export function localizeServerError(err: unknown, t: Translation): string {
  const parsed = parseAppError(err);
  if (!parsed) {
    log.error("Untranslated server error", { err });
    return t.errors.generic;
  }
  const entry = (t.errors as Record<string, unknown>)[parsed.code];
  if (typeof entry === "string") return entry;
  if (typeof entry === "function") {
    const args = parsed.params.map((p) => {
      const n = Number(p);
      return Number.isNaN(n) ? p : n;
    });
    try {
      const out = (entry as (...a: (string | number)[]) => string)(...args);
      if (typeof out === "string") return out;
    } catch (fnErr) {
      log.error("Failed to format server error", { code: parsed.code, err: fnErr });
    }
  } else {
    log.error("Unknown server error code", { code: parsed.code });
  }
  return t.errors.generic;
}
