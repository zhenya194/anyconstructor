import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EditorPalette } from "@/components/editor/EditorPalette";
import { BLOCK_GROUP_ORDER, getBlockGroupLabels, getBlockMeta } from "@/components/editor/meta";
import { LocaleProvider } from "@/lib/i18n";
import { ru } from "@/lib/i18n/locales/ru";

describe("editor palette block order", () => {
  it("lists yellow DB blocks after the light-green dialog and 'more' blocks", () => {
    const types = getBlockMeta(ru).map((m) => m.type);
    const lastDb = Math.max(...types.map((t, i) => (t.startsWith("db_") ? i : -1)));
    expect(types.slice(-4)).toEqual(["db_insert", "db_get", "db_update", "db_delete"]);
    expect(lastDb).toBe(types.length - 1);
  });

  it("puts the DB group last in the add-block menu order", () => {
    expect(BLOCK_GROUP_ORDER[BLOCK_GROUP_ORDER.length - 1]).toBe("db");
    expect(Object.keys(getBlockGroupLabels(ru))).toEqual([...BLOCK_GROUP_ORDER]);
  });

  it("renders the palette with DB items after HTTP, goto, delay and dialog blocks", () => {
    render(
      <LocaleProvider initialLocale="ru">
        <EditorPalette
          platform="telegram"
          addTrigger={() => {}}
          addInit={() => {}}
          addBlock={() => {}}
        />
      </LocaleProvider>,
    );
    const labels = screen.getAllByRole("button").map((el) => el.textContent?.trim() ?? "");
    const indexOf = (label: string) => labels.indexOf(label);
    const firstDb = Math.min(
      indexOf("Добавить в БД"),
      indexOf("Получить из БД"),
      indexOf("Обновить в БД"),
      indexOf("Удалить из БД"),
    );
    expect(firstDb).toBeGreaterThan(indexOf("HTTP-запрос"));
    expect(firstDb).toBeGreaterThan(indexOf("Переход к команде"));
    expect(firstDb).toBeGreaterThan(indexOf("Пауза"));
    expect(firstDb).toBeGreaterThan(indexOf("Перейти к шагу"));
    expect(firstDb).toBeGreaterThan(indexOf("Сбросить шаг"));
  });
});
