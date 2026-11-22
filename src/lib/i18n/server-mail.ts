/**
 * Mail strings per locale — re-exports the `mails` section of the shared
 * translations so server code can pick content for a specific recipient.
 * Pure data transforms, safe to import anywhere (no server-only APIs).
 */
import type { Locale, Translation } from "./types";
import { be } from "./locales/be";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { hi } from "./locales/hi";
import { it } from "./locales/it";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { pl } from "./locales/pl";
import { pt } from "./locales/pt";
import { ru } from "./locales/ru";
import { tr } from "./locales/tr";
import { uk } from "./locales/uk";
import { zh } from "./locales/zh";

export type MailStrings = Translation["mails"];

const MAILS: Record<Locale, MailStrings> = {
  ru: ru.mails,
  en: en.mails,
  de: de.mails,
  es: es.mails,
  uk: uk.mails,
  be: be.mails,
  fr: fr.mails,
  it: it.mails,
  zh: zh.mails,
  ja: ja.mails,
  ko: ko.mails,
  pt: pt.mails,
  hi: hi.mails,
  tr: tr.mails,
  pl: pl.mails,
};

export function mailStrings(locale: Locale): MailStrings {
  return MAILS[locale] ?? MAILS.en;
}
