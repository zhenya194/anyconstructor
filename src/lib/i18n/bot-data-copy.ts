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
  newTable: string;
  editTable: string;
  deleteTable: string;
  deleteTableConfirm: string;
  tableName: string;
  tableNamePlaceholder: string;
  columnName: string;
  columnNamePlaceholder: string;
  addColumn: string;
  removeColumn: string;
  saveTable: string;
  typeText: string;
  typeInteger: string;
  typeReal: string;
  tableCreated: (name: string) => string;
  tableUpdated: (name: string) => string;
  tableDeleted: (name: string) => string;
  tableSaveFailed: string;
  schemaInvalid: string;
  schemaInvalidIdentifiers: string;
  schemaHint: string;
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
  newTable: "New table",
  editTable: "Edit table",
  deleteTable: "Delete table",
  deleteTableConfirm:
    "Delete this table from the project? The bot will stop creating it at its next start.",
  tableName: "Table name",
  tableNamePlaceholder: "table_name",
  columnName: "Column",
  columnNamePlaceholder: "column_name",
  addColumn: "Add column",
  removeColumn: "Remove column",
  saveTable: "Save table",
  typeText: "Text",
  typeInteger: "Integer",
  typeReal: "Real",
  tableCreated: (name) => `Table «${name}» added`,
  tableUpdated: (name) => `Table «${name}» saved`,
  tableDeleted: (name) => `Table «${name}» deleted`,
  tableSaveFailed: "Could not change the table",
  schemaInvalid: "Give the table a name and at least one named column",
  schemaInvalidIdentifiers: "Table and column names may contain only Latin letters, digits and «_»",
  schemaHint:
    "The tables come from the «Database» init block. Changes are saved with the project, and the bot creates the tables at its next start. Use Latin letters, digits and «_» for table and column names.",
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
  newTable: "Новая таблица",
  editTable: "Изменить таблицу",
  deleteTable: "Удалить таблицу",
  deleteTableConfirm:
    "Удалить таблицу из проекта? При следующем запуске бот перестанет её создавать.",
  tableName: "Имя таблицы",
  tableNamePlaceholder: "table_name",
  columnName: "Столбец",
  columnNamePlaceholder: "column_name",
  addColumn: "Добавить столбец",
  removeColumn: "Удалить столбец",
  saveTable: "Сохранить таблицу",
  typeText: "Текст",
  typeInteger: "Целое",
  typeReal: "Дробное",
  tableCreated: (name) => `Таблица «${name}» добавлена`,
  tableUpdated: (name) => `Таблица «${name}» сохранена`,
  tableDeleted: (name) => `Таблица «${name}» удалена`,
  tableSaveFailed: "Не удалось изменить таблицу",
  schemaInvalid: "Укажите имя таблицы и хотя бы один именованный столбец",
  schemaInvalidIdentifiers:
    "В именах таблицы и столбцов допустимы только латинские буквы, цифры и «_»",
  schemaHint:
    "Таблицы задаёт блок «Инициализация: База данных». Изменения сохраняются вместе с проектом, а таблицы бот создаёт при следующем запуске. В именах таблицы и столбцов используйте латинские буквы, цифры и «_».",
};

export function botDataCopy(locale: Locale | string | null | undefined): BotDataCopy {
  return locale === "ru" ? RU : EN;
}
