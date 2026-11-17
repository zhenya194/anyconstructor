/**
 * Mail strings per locale — re-exports the `mails` section of the shared
 * translations so server code can pick content for a specific recipient.
 * Pure data transforms, safe to import anywhere (no server-only APIs).
 */
import type { Locale, Translation } from "./types";
import { ru } from "./locales/ru";
import { en } from "./locales/en";
import { de } from "./locales/de";
import { es } from "./locales/es";
import { uk } from "./locales/uk";

export type MailStrings = Translation["mails"];

const MAILS: Record<Locale, MailStrings> = {
  ru: ru.mails,
  en: en.mails,
  de: de.mails,
  es: es.mails,
  uk: uk.mails,
};

export function mailStrings(locale: Locale): MailStrings {
  return MAILS[locale] ?? MAILS.en;
}
