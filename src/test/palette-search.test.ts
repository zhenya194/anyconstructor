import { describe, expect, it } from "vitest";

import {
  getBlockGroupLabels,
  getBlockMeta,
  getInitMeta,
  getTriggerMeta,
} from "../components/editor/meta";
import { normalizeSearch, searchPalette } from "../components/editor/paletteSearch";
import { en } from "../lib/i18n/locales/en";
import { ru } from "../lib/i18n/locales/ru";

function blocks(locale: typeof ru) {
  const groupLabels = getBlockGroupLabels(locale);
  return getBlockMeta(locale).map((block) => ({
    ...block,
    kind: "block" as const,
    groupLabel: groupLabels[block.group],
  }));
}

function types<T extends { type: string }>(items: readonly T[]): string[] {
  return items.map((item) => item.type);
}

describe("palette search", () => {
  it("normalizes case, diacritics, ё and punctuation", () => {
    expect(normalizeSearch("  БД  ")).toBe("бд");
    expect(normalizeSearch("Émoji!")).toBe("emoji");
    expect(normalizeSearch("fsm_set")).toBe("fsm set");
    expect(normalizeSearch("ёлка")).toBe("елка");
  });

  it("keeps the original order for an empty query", () => {
    const items = blocks(ru);
    expect(types(searchPalette(items, "   "))).toEqual(types(items));
  });

  it("finds database blocks by the Russian shorthand «БД»", () => {
    expect(types(searchPalette(blocks(ru), "БД"))).toEqual([
      "db_insert",
      "db_get",
      "db_update",
      "db_delete",
    ]);
  });

  it("finds FSM blocks by the Russian shorthand «фсм»", () => {
    expect(types(searchPalette(blocks(ru), "фсм"))).toEqual([
      "fsm_set",
      "fsm_listen",
      "fsm_if",
      "fsm_reset",
    ]);
  });

  it("finds FSM blocks by the English acronym and by «шаг»", () => {
    expect(types(searchPalette(blocks(ru), "fsm"))).toEqual([
      "fsm_set",
      "fsm_listen",
      "fsm_if",
      "fsm_reset",
    ]);
    expect(new Set(types(searchPalette(blocks(ru), "шаг")))).toEqual(
      new Set(["fsm_set", "fsm_listen", "fsm_if", "fsm_reset"]),
    );
  });

  it("finds database blocks by the group name «база данных»", () => {
    expect(types(searchPalette(blocks(ru), "база данных"))).toEqual([
      "db_insert",
      "db_get",
      "db_update",
      "db_delete",
    ]);
  });

  it("narrows the list with every query token", () => {
    expect(types(searchPalette(blocks(ru), "удалить бд"))).toEqual(["db_delete"]);
  });

  it("handles Russian word forms", () => {
    expect(types(searchPalette(blocks(ru), "кнопки"))[0]).toBe("buttons");
    expect(types(searchPalette(blocks(ru), "сообщения"))[0]).toBe("message");
    expect(types(searchPalette(blocks(ru), "переменные"))[0]).toBe("set_variable");
  });

  it("matches block types and English keywords in the English locale", () => {
    expect(types(searchPalette(blocks(en), "database"))).toEqual([
      "db_insert",
      "db_get",
      "db_update",
      "db_delete",
    ]);
    expect(types(searchPalette(blocks(en), "http"))).toEqual(["http_request"]);
  });

  it("searches triggers and init blocks too", () => {
    const triggers = getTriggerMeta(ru).map((trigger) => ({
      kind: "trigger" as const,
      type: trigger.trigger,
      label: trigger.label,
    }));
    expect(types(searchPalette(triggers, "кнопки"))).toEqual(["callback"]);

    const inits = getInitMeta(ru).map((init) => ({
      kind: "init" as const,
      type: init.type,
      label: init.label,
      groupLabel: ru.editor.initializationLabel,
    }));
    expect(types(searchPalette(inits, "бд"))).toEqual(["db_init"]);
  });

  it("ignores punctuation-only fields and matches longer word forms", () => {
    const items = [
      { kind: "block" as const, type: "custom", label: "Кнопка", keywords: ["!!!"] },
      { kind: "block" as const, type: "other", label: "Other" },
    ];
    expect(types(searchPalette(items, "кнопками"))).toEqual(["custom"]);
  });

  it("returns nothing when no block matches", () => {
    expect(searchPalette(blocks(ru), "zzz")).toEqual([]);
  });
});
