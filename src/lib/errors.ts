/**
 * Stable, locale-independent codes for errors thrown by server functions.
 * Safety net for the 5 supported locales: the server cannot know the user's
 * language, so it throws `appError(code, params)` and the client maps the code
 * to a translated message via `localizeServerError` (see lib/i18n/localize-error).
 *
 * The wire format is deliberately trivial (`appError:<code>[:p1,p2]`) because
 * TanStack Start only carries `Error.message` across the boundary.
 */
export const APP_ERROR_PREFIX = "appError:";

export type ParsedAppError = { code: string; params: string[] };

/** Builds a coded, user-safe error. Params must be numbers/short ASCII strings. */
export function appError(code: string, ...params: (string | number)[]): Error {
  const suffix = params.length ? `:${params.join(",")}` : "";
  return new Error(`${APP_ERROR_PREFIX}${code}${suffix}`);
}

/** Inverse of appError. Returns null for foreign/unknown errors. */
export function parseAppError(err: unknown): ParsedAppError | null {
  const message = err instanceof Error ? err.message : String(err);
  if (!message.startsWith(APP_ERROR_PREFIX)) return null;
  const body = message.slice(APP_ERROR_PREFIX.length);
  const sep = body.indexOf(":");
  if (sep === -1) return { code: body, params: [] };
  const code = body.slice(0, sep);
  if (!code) return null;
  return { code, params: body.slice(sep + 1).split(",") };
}
