/**
 * Node-only access to the SQLite file of a hosted bot.
 *
 * The generated project keeps its tables in `data/hosting/bots/<botId>/bot.db`
 * (see `DB_HELPERS_BODY` in lib/codegen/shared.ts). This module opens that file
 * per call, lists the tables and edits single rows. It never imports codegen or
 * the hosting manager, so it is safe to call while the bot process is running.
 *
 * Table and column names are quoted identifiers, values are bound parameters,
 * and every write checks sqlite_master/pragma_table_info first — a name from the
 * client is never trusted.
 *
 * Never import this module statically from client code.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  BotDbColumn,
  BotDbCsvResult,
  BotDbRow,
  BotDbRowsResult,
  BotDbTablesResult,
  BotDbUsersResult,
  BotDbWriteResult,
} from "./bot-data";

const HOSTING_DIR = process.env["ANYCONSTRUCTOR_HOSTING_DIR"]
  ? path.resolve(process.env["ANYCONSTRUCTOR_HOSTING_DIR"])
  : path.resolve(process.cwd(), "data", "hosting");

export const BOT_DB_FILE = "bot.db";

const MAX_TABLES = 100;
const MAX_PAGE_SIZE = 200;
const MAX_USER_ROWS = 50;
const MAX_EXPORT_ROWS = 100_000;
/** Spreadsheet apps only detect UTF-8 in CSV when the file starts with this. */
const UTF8_BOM = "\uFEFF";

/** SQLite file of one hosted bot. The bot id is generated server-side. */
export function botDbPath(botId: string): string {
  return path.join(HOSTING_DIR, "bots", botId, BOT_DB_FILE);
}

/** True when the bot has run at least once and created its database file. */
export function botDbExists(botId: string): boolean {
  return existsSync(botDbPath(botId));
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Read-only by default; writes need a writable handle. */
function openDb(file: string, readOnly: boolean): DatabaseSync {
  return new DatabaseSync(file, { readOnly });
}

function columnsOf(db: DatabaseSync, table: string): BotDbColumn[] {
  const rows = db.prepare("SELECT name, type, pk FROM pragma_table_info(?)").all(table) as {
    name: string;
    type: string;
    pk: number;
  }[];
  return rows.map((r) => ({
    name: r.name,
    type: (r.type || "text").toLowerCase(),
    primaryKey: Number(r.pk) > 0,
  }));
}

function countRows(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`).get() as
    { n: number | bigint } | undefined;
  return Number(row?.n ?? 0);
}

function tableNames(db: DatabaseSync): string[] {
  const rows = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

/** Converts a SQLite cell to something the client can render. */
function cellValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  // Number() loses precision past 2^53; keep such ids as text so the UI shows
  // the exact value instead of a rounded one.
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }
  if (typeof value === "number" || typeof value === "string") return value;
  if (value instanceof Uint8Array) return `[binary ${value.byteLength} B]`;
  return String(value);
}

/**
 * Reads rows with big integers as `bigint`: node:sqlite otherwise throws a
 * RangeError as soon as any cell holds an integer past 2^53 (a Telegram chat
 * id, for example), which used to break the whole Data panel.
 */
function readRows(
  db: DatabaseSync,
  sql: string,
  ...params: (string | number)[]
): Record<string, unknown>[] {
  const statement = db.prepare(sql);
  statement.setReadBigInts(true);
  return statement.all(...params) as Record<string, unknown>[];
}

function toRows(raw: Record<string, unknown>[]): BotDbRow[] {
  return raw.map((record) => {
    const { __rid, ...values } = record;
    const mapped: Record<string, string | number | null> = {};
    for (const [key, value] of Object.entries(values)) mapped[key] = cellValue(value);
    return { rowId: Number(__rid ?? 0), values: mapped };
  });
}

function clampPage(limit: number, offset: number): { limit: number; offset: number } {
  const size = Number.isFinite(limit) ? Math.trunc(limit) : MAX_PAGE_SIZE;
  const from = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  return {
    limit: Math.min(Math.max(size, 1), MAX_PAGE_SIZE),
    offset: Math.max(from, 0),
  };
}

/** Tables (with columns and row counts) of the bot database, newest schema first. */
export function listBotDbTables(botId: string): BotDbTablesResult {
  if (!botDbExists(botId)) return { exists: false, tables: [] };
  const db = openDb(botDbPath(botId), true);
  try {
    const tables = tableNames(db)
      .slice(0, MAX_TABLES)
      .map((name) => ({ name, columns: columnsOf(db, name), rowCount: countRows(db, name) }));
    return { exists: true, tables };
  } finally {
    db.close();
  }
}

/** One page of rows, newest first (the bot appends rows, so the last ones matter most). */
export function readBotDbRows(
  botId: string,
  table: string,
  page: { limit?: number; offset?: number } = {},
): BotDbRowsResult {
  const { limit, offset } = clampPage(page.limit ?? MAX_PAGE_SIZE, page.offset ?? 0);
  const empty: BotDbRowsResult = {
    exists: botDbExists(botId),
    table,
    columns: [],
    rows: [],
    total: 0,
    limit,
    offset,
  };
  if (!empty.exists) return empty;
  const db = openDb(botDbPath(botId), true);
  try {
    if (!tableNames(db).includes(table)) return empty;
    const columns = columnsOf(db, table);
    const total = countRows(db, table);
    const rows = readRows(
      db,
      `SELECT rowid AS __rid, * FROM ${quoteIdent(table)} ORDER BY rowid DESC LIMIT ? OFFSET ?`,
      limit,
      offset,
    );
    return { exists: true, table, columns, rows: toRows(rows), total, limit, offset };
  } finally {
    db.close();
  }
}

/** Rows of the tables that look like user lists («users», «user», «members»…). */
export function readBotDbUsers(botId: string): BotDbUsersResult {
  if (!botDbExists(botId)) return { users: [] };
  const db = openDb(botDbPath(botId), true);
  try {
    const users: BotDbUsersResult["users"] = [];
    for (const name of tableNames(db).slice(0, MAX_TABLES)) {
      if (!isUserTable(name)) continue;
      const rows = readRows(
        db,
        `SELECT rowid AS __rid, * FROM ${quoteIdent(name)} ORDER BY rowid DESC LIMIT ?`,
        MAX_USER_ROWS,
      );
      users.push({ table: name, columns: columnsOf(db, name), rows: toRows(rows) });
    }
    return { users };
  } finally {
    db.close();
  }
}

/** Heuristic for the user list: the table names the templates and docs use. */
export function isUserTable(name: string): boolean {
  return /users?|members?|people|пользовател|участник/i.test(name);
}

export function updateBotDbCell(
  botId: string,
  table: string,
  rowId: number,
  column: string,
  value: string | number | null,
): BotDbWriteResult {
  if (!botDbExists(botId)) return { ok: false };
  const db = openDb(botDbPath(botId), false);
  try {
    if (!tableNames(db).includes(table)) return { ok: false };
    if (!columnsOf(db, table).some((c) => c.name === column)) return { ok: false };
    const result = db
      .prepare(`UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ? WHERE rowid = ?`)
      .run(value, rowId);
    return { ok: Number(result.changes) > 0 };
  } finally {
    db.close();
  }
}

export function insertBotDbRow(
  botId: string,
  table: string,
  values: Record<string, string | number | null>,
): BotDbWriteResult {
  if (!botDbExists(botId)) return { ok: false };
  const db = openDb(botDbPath(botId), false);
  try {
    if (!tableNames(db).includes(table)) return { ok: false };
    const known = new Set(columnsOf(db, table).map((c) => c.name));
    const pairs = Object.entries(values).filter(([column]) => known.has(column));
    if (pairs.length === 0) return { ok: false };
    const columns = pairs.map(([column]) => quoteIdent(column)).join(", ");
    const placeholders = pairs.map(() => "?").join(", ");
    const result = db
      .prepare(`INSERT INTO ${quoteIdent(table)} (${columns}) VALUES (${placeholders})`)
      .run(...pairs.map(([, value]) => value));
    return { ok: Number(result.changes) > 0 };
  } finally {
    db.close();
  }
}

/**
 * One CSV field. Text that a spreadsheet would run as a formula gets a leading
 * apostrophe; quotes, commas and line breaks are escaped per RFC 4180.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Header line plus one line per row, CRLF-separated. */
export function toCsv(columns: BotDbColumn[], rows: BotDbRow[]): string {
  const lines = [columns.map((column) => csvCell(column.name)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((column) => csvCell(row.values[column.name] ?? null)).join(","));
  }
  return lines.join("\r\n");
}

/** Keeps the download name safe on every OS; letters and digits survive. */
function csvFilename(table: string): string {
  const safe = table.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "");
  return `${safe || "table"}.csv`;
}

/** The whole table, oldest row first, so a spreadsheet reads it like the bot wrote it. */
export function exportBotDbCsv(botId: string, table: string): BotDbCsvResult {
  const failed: BotDbCsvResult = { ok: false, filename: "", csv: "", rowCount: 0 };
  if (!botDbExists(botId)) return failed;
  const db = openDb(botDbPath(botId), true);
  try {
    if (!tableNames(db).includes(table)) return failed;
    const columns = columnsOf(db, table);
    const rows = toRows(
      readRows(
        db,
        `SELECT rowid AS __rid, * FROM ${quoteIdent(table)} ORDER BY rowid ASC LIMIT ?`,
        MAX_EXPORT_ROWS,
      ),
    );
    return {
      ok: true,
      filename: csvFilename(table),
      csv: UTF8_BOM + toCsv(columns, rows),
      rowCount: rows.length,
    };
  } finally {
    db.close();
  }
}

export function deleteBotDbRow(botId: string, table: string, rowId: number): BotDbWriteResult {
  if (!botDbExists(botId)) return { ok: false };
  const db = openDb(botDbPath(botId), false);
  try {
    if (!tableNames(db).includes(table)) return { ok: false };
    const result = db.prepare(`DELETE FROM ${quoteIdent(table)} WHERE rowid = ?`).run(rowId);
    return { ok: Number(result.changes) > 0 };
  } finally {
    db.close();
  }
}
