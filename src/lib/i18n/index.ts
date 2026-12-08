import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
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

export type { Locale, Translation, DemoBot, DemoChatLine } from "./types";

// ---------------------------------------------------------------------------
// Locale types & metadata
// ---------------------------------------------------------------------------
export const LOCALES: { code: Locale; label: string; nativeLabel: string }[] = [
  { code: "ru", label: "Russian", nativeLabel: "Русский" },
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "de", label: "German", nativeLabel: "Deutsch" },
  { code: "es", label: "Spanish", nativeLabel: "Español" },
  { code: "uk", label: "Ukrainian", nativeLabel: "Українська" },
  { code: "be", label: "Belarusian", nativeLabel: "Беларуская" },
  { code: "fr", label: "French", nativeLabel: "Français" },
  { code: "it", label: "Italian", nativeLabel: "Italiano" },
  { code: "zh", label: "Chinese", nativeLabel: "中文" },
  { code: "ja", label: "Japanese", nativeLabel: "日本語" },
  { code: "ko", label: "Korean", nativeLabel: "한국어" },
  { code: "pt", label: "Portuguese", nativeLabel: "Português" },
  { code: "hi", label: "Hindi", nativeLabel: "हिन्दी" },
  { code: "tr", label: "Turkish", nativeLabel: "Türkçe" },
  { code: "pl", label: "Polish", nativeLabel: "Polski" },
];

const translations: Record<Locale, Translation> = {
  ru,
  en,
  de,
  es,
  uk,
  be,
  fr,
  it,
  zh,
  ja,
  ko,
  pt,
  hi,
  tr,
  pl,
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translation;
}

export const LocaleContext = createContext<LocaleContextValue | null>(null);

interface LocaleProviderProps {
  initialLocale?: Locale;
  children: ReactNode;
}

export function LocaleProvider({ initialLocale, children }: LocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (initialLocale && SUPPORTED.has(initialLocale)) return initialLocale;
    if (typeof localStorage !== "undefined") {
      try {
        const stored = localStorage.getItem("locale");
        if (stored && SUPPORTED.has(stored)) return stored as Locale;
      } catch {
        // Safari private mode can throw on localStorage access; fall through.
      }
    }
    return getSystemLocale();
  });

  // Stable identity: consumers list setLocale in effect dependencies (session
  // and locale syncing), and a fresh function on every render would re-run them.
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("locale", next);
      } catch {
        // Storage may be unavailable (e.g. Safari private mode); the locale still applies.
      }
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
    }
  }, []);

  const value: LocaleContextValue = useMemo(
    () => ({ locale, setLocale, t: translations[locale] ?? translations.en }),
    [locale, setLocale],
  );

  return createElement(LocaleContext.Provider, { value }, children);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useTranslation() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useTranslation must be used within a LocaleProvider");
  return ctx;
}

export { localizeServerError } from "./localize-error";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SUPPORTED = new Set<string>(LOCALES.map((l) => l.code));

export function getSystemLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const lang = navigator.language ?? "";
  const code = lang.split("-")[0]?.toLowerCase() ?? "";
  return SUPPORTED.has(code) ? (code as Locale) : "en";
}

export function resolveInitialLocale(storedLocale: string | null): Locale {
  if (storedLocale && SUPPORTED.has(storedLocale)) return storedLocale as Locale;
  return getSystemLocale();
}
