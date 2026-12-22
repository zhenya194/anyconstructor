import { describe, expect, it } from "vitest";

import { LOCALES, type Locale, type Translation } from "@/lib/i18n";
import { be } from "@/lib/i18n/locales/be";
import { de } from "@/lib/i18n/locales/de";
import { en } from "@/lib/i18n/locales/en";
import { es } from "@/lib/i18n/locales/es";
import { fr } from "@/lib/i18n/locales/fr";
import { hi } from "@/lib/i18n/locales/hi";
import { it as itLocale } from "@/lib/i18n/locales/it";
import { ja } from "@/lib/i18n/locales/ja";
import { ko } from "@/lib/i18n/locales/ko";
import { pl } from "@/lib/i18n/locales/pl";
import { pt } from "@/lib/i18n/locales/pt";
import { ru } from "@/lib/i18n/locales/ru";
import { tr } from "@/lib/i18n/locales/tr";
import { uk } from "@/lib/i18n/locales/uk";
import { zh } from "@/lib/i18n/locales/zh";

const TRANSLATIONS: Record<Locale, Translation> = {
  ru,
  en,
  de,
  es,
  uk,
  be,
  fr,
  it: itLocale,
  zh,
  ja,
  ko,
  pt,
  hi,
  tr,
  pl,
};

type Leaf = string | ((...args: never[]) => string);

/** Every string/function leaf of a translation tree, keyed by its dotted path. */
function leaves(value: unknown, prefix = ""): Map<string, Leaf> {
  const out = new Map<string, Leaf>();
  if (typeof value === "string" || typeof value === "function") {
    out.set(prefix, value as Leaf);
    return out;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      for (const [path, leaf] of leaves(child, prefix ? `${prefix}.${key}` : key)) {
        out.set(path, leaf);
      }
    }
  }
  return out;
}

const ARG_SETS: unknown[][] = [
  [],
  [0],
  [1],
  [2],
  [5],
  [11],
  [21],
  ["name"],
  ["name", "other"],
  [true],
  [false],
  ["", 5],
  [5, 10],
];

describe("locale catalog", () => {
  it("gives every locale the same shape as English", () => {
    const english = [...leaves(TRANSLATIONS.en).keys()].sort();
    for (const { code } of LOCALES) {
      expect([...leaves(TRANSLATIONS[code]).keys()].sort(), code).toEqual(english);
    }
  });

  it("covers every catalog leaf from the exported list", () => {
    for (const { code } of LOCALES) {
      expect(TRANSLATIONS[code], code).toBeDefined();
    }
  });

  it("runs every translation function without throwing", () => {
    for (const { code } of LOCALES) {
      for (const [path, leaf] of leaves(TRANSLATIONS[code])) {
        if (typeof leaf !== "function") continue;
        for (const args of ARG_SETS) {
          const out = (leaf as (...a: unknown[]) => unknown)(...args);
          expect(typeof out, `${code}.${path}(${args.join(", ")})`).toBe("string");
        }
      }
    }
  });

  it("keeps message block copy free of parenthetical notes", () => {
    for (const { code } of LOCALES) {
      for (const [path, leaf] of leaves(TRANSLATIONS[code])) {
        if (!path.startsWith("blocks.message.") && !path.startsWith("blocks.media.")) continue;
        if (typeof leaf === "string") {
          expect(leaf, `${code}.${path}`).not.toMatch(/[()（）]/);
          continue;
        }
        for (const args of ARG_SETS) {
          const out = (leaf as (...a: unknown[]) => string)(...args);
          expect(out, `${code}.${path}(${args.join(", ")})`).not.toMatch(/[()（）]/);
        }
      }
    }
  });

  it("pluralizes countable labels for every locale", () => {
    for (const { code } of LOCALES) {
      const t = TRANSLATIONS[code];
      expect(t.marketplace.commands(1).length).toBeGreaterThan(0);
      expect(t.marketplace.commands(2).length).toBeGreaterThan(0);
      expect(t.marketplace.commands(5).length).toBeGreaterThan(0);
      expect(t.dashboard.greeting("Alex")).toContain("Alex");
    }
  });
});
