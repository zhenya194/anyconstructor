/**
 * UI copy for the editor's «Data» tab (viewing and editing the hosted bot's
 * SQLite tables). Russian and English are provided; other locales fall back to
 * English, like the other feature copy modules.
 */
import type { Locale } from "./types";

export type BotDataCopy = {
  title: string;
  subtitle: string;
  tabTables: string;
  tabUsers: string;
  refresh: string;
  loading: string;
  emptyTables: string;
  notHosted: string;
  notHostedHint: string;
  emptyRows: string;
  rowCount: (count: number) => string;
  addRow: string;
  exportCsv: string;
  exported: (count: number) => string;
  exportEmpty: string;
  add: string;
  cancel: string;
  deleteRow: string;
  deleteConfirm: string;
  saved: string;
  saveFailed: string;
  readOnly: string;
  usersEmpty: string;
  usersHint: string;
  valuePlaceholder: string;
  page: (from: number, to: number, total: number) => string;
  prev: string;
  next: string;
  tableLabel: string;
  columnsCount: (count: number) => string;
};

const EN: BotDataCopy = {
  title: "Data",
  subtitle: "Tables and users of the running bot",
  tabTables: "Tables",
  tabUsers: "Users",
  refresh: "Refresh",
  loading: "Loading…",
  emptyTables: "No tables yet",
  notHosted: "The bot database does not exist yet",
  notHostedHint:
    "The tables appear after the bot starts for the first time: the «Database» block creates them at launch.",
  emptyRows: "No rows in this table",
  rowCount: (count) => (count === 1 ? "1 row" : `${count} rows`),
  addRow: "Add row",
  exportCsv: "Download CSV",
  exported: (count) => (count === 1 ? "Exported 1 row" : `Exported ${count} rows`),
  exportEmpty: "Nothing to export: this table is empty or does not exist",
  add: "Add",
  cancel: "Cancel",
  deleteRow: "Delete row",
  deleteConfirm: "Delete this row? This cannot be undone.",
  saved: "Saved",
  saveFailed: "Could not save the change",
  readOnly: "Viewers cannot edit the data",
  usersEmpty: "No user table found",
  usersHint: "User tables are the ones named «users», «user» or «members».",
  valuePlaceholder: "Value",
  page: (from, to, total) => `${from}–${to} of ${total}`,
  prev: "Previous page",
  next: "Next page",
  tableLabel: "Tables",
  columnsCount: (count) => (count === 1 ? "1 column" : `${count} columns`),
};

const RU: BotDataCopy = {
  title: "Данные",
  subtitle: "Таблицы и пользователи запущенного бота",
  tabTables: "Таблицы",
  tabUsers: "Пользователи",
  refresh: "Обновить",
  loading: "Загрузка…",
  emptyTables: "Таблиц пока нет",
  notHosted: "Базы данных бота ещё нет",
  notHostedHint:
    "Таблицы появятся после первого запуска бота: их создаёт блок «Инициализация: БД».",
  emptyRows: "В этой таблице нет строк",
  rowCount: (count) => `${count} стр.`,
  addRow: "Добавить строку",
  exportCsv: "Скачать CSV",
  exported: (count) => `Строк выгружено: ${count}`,
  exportEmpty: "Нечего выгружать: таблица пуста или её нет",
  add: "Добавить",
  cancel: "Отмена",
  deleteRow: "Удалить строку",
  deleteConfirm: "Удалить эту строку? Отменить действие нельзя.",
  saved: "Сохранено",
  saveFailed: "Не удалось сохранить изменение",
  readOnly: "Наблюдатели не могут менять данные",
  usersEmpty: "Таблица пользователей не найдена",
  usersHint: "Таблицы пользователей — те, что названы «users», «user» или «members».",
  valuePlaceholder: "Значение",
  page: (from, to, total) => `${from}–${to} из ${total}`,
  prev: "Предыдущая страница",
  next: "Следующая страница",
  tableLabel: "Таблицы",
  columnsCount: (count) => `${count} столб.`,
};

export function botDataCopy(locale: Locale | string | null | undefined): BotDataCopy {
  return locale === "ru" ? RU : EN;
}
