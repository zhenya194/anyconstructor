/**
 * Locale resolution for server-generated content (mails). The user's stored
 * locale wins; brand-new accounts without one fall back to their browser's
 * Accept-Language header, then to English.
 */
import { getRequestHeader } from "@tanstack/react-start/server";
import type { Locale } from "./i18n/types";

const SUPPORTED: readonly Locale[] = [
  "ru",
  "en",
  "de",
  "es",
  "uk",
  "it",
  "fr",
  "be",
  "zh",
  "ja",
  "ko",
  "pt",
  "hi",
  "tr",
  "pl",
];

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (SUPPORTED as readonly string[]).includes(value);
}

export function acceptLanguageLocale(): Locale {
  const header = getRequestHeader("accept-language") ?? "";
  for (const part of header.split(",")) {
    const code = part.trim().split(";")[0]?.trim().slice(0, 2).toLowerCase();
    if (code && isLocale(code)) return code;
  }
  return "en";
}

/** Stored user locale if set and supported, otherwise the request's Accept-Language. */
export function userContentLocale(userLocale: string | null | undefined): Locale {
  return isLocale(userLocale) ? userLocale : acceptLanguageLocale();
}

/** Stored user locale only, for background jobs that run outside a request. */
export function storedContentLocale(userLocale: string | null | undefined): Locale {
  return isLocale(userLocale) ? userLocale : "en";
}
