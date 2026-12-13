/**
 * Server functions for the database of a hosted bot.
 *
 * The running Python bot keeps its tables in `data/hosting/bots/<botId>/bot.db`
 * (created by the codegen from the «Database» init block). The editor can list
 * the tables, read rows and edit them from here. Reads need the `data`
 * capability; writes need both `edit` and `data`, so viewers and editors
 * without the grant stay away from the bot's tables.
 *
 * The file is opened per call, so the bot process and the editor never share a
 * connection.
 */
import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

export type BotDbColumn = { name: string; type: string; primaryKey: boolean };

export type BotDbTable = { name: string; columns: BotDbColumn[]; rowCount: number };

/** One row; `values` is keyed by column name and never contains `rowid`. */
export type BotDbRow = { rowId: number; values: Record<string, string | number | null> };

export type BotDbTablesResult = { exists: boolean; tables: BotDbTable[] };

export type BotDbRowsResult = {
  exists: boolean;
  table: string;
  columns: BotDbColumn[];
  rows: BotDbRow[];
  total: number;
  limit: number;
  offset: number;
};

export type BotDbUsersResult = {
  users: { table: string; columns: BotDbColumn[]; rows: BotDbRow[] }[];
};

/** A whole table as RFC 4180 CSV with a UTF-8 BOM so spreadsheet apps read it right. */
export type BotDbCsvResult = {
  ok: boolean;
  filename: string;
  csv: string;
  rowCount: number;
};

/** Mutations report `ok: false` instead of throwing when the table is gone or the bot is not hosted yet. */
export type BotDbWriteResult = { ok: boolean };

export const BOT_DB_PAGE_SIZE = 50;
const MAX_IDENTIFIER_LENGTH = 128;
const MAX_INSERT_COLUMNS = 64;

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

function parseIdentifier(value: unknown, code: string): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length === 0 || name.length > MAX_IDENTIFIER_LENGTH) throw appError(code);
  return name;
}

function parseTableInput(input: unknown): { botId: string; table: string } {
  const { botId } = parseBotId(input);
  return {
    botId,
    table: parseIdentifier((input as { table?: unknown } | null)?.table, "invalidBotId"),
  };
}

function parseRowId(value: unknown): number {
  const rowId = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(rowId) || rowId < 1) throw appError("invalidBotId");
  return rowId;
}

function parseDbValue(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  // Keep stored text bounded; the UI edits single cells, not documents.
  return value.length > 10_000 ? value.slice(0, 10_000) : value;
}

function parseCellInput(input: unknown): {
  botId: string;
  table: string;
  rowId: number;
  column: string;
  value: string | number | null;
} {
  const { botId, table } = parseTableInput(input);
  const i = input as { rowId?: unknown; column?: unknown; value?: unknown } | null;
  return {
    botId,
    table,
    rowId: parseRowId(i?.rowId),
    column: parseIdentifier(i?.column, "invalidBotId"),
    value: parseDbValue(i?.value),
  };
}

function parseRowInput(input: unknown): { botId: string; table: string; rowId: number } {
  const { botId, table } = parseTableInput(input);
  return { botId, table, rowId: parseRowId((input as { rowId?: unknown } | null)?.rowId) };
}

function parseInsertInput(input: unknown): {
  botId: string;
  table: string;
  values: Record<string, string | number | null>;
} {
  const { botId, table } = parseTableInput(input);
  const raw = (input as { values?: unknown } | null)?.values;
  const values: Record<string, string | number | null> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(
      0,
      MAX_INSERT_COLUMNS,
    )) {
      if (key.length === 0 || key.length > MAX_IDENTIFIER_LENGTH) continue;
      values[key] = parseDbValue(value);
    }
  }
  return { botId, table, values };
}

export const listBotDbTables = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<BotDbTablesResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.listBotDbTables(data.botId);
  });

export const getBotDbRows = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; table: string; limit: number; offset: number } => {
    const { botId, table } = parseTableInput(input);
    const i = input as { limit?: unknown; offset?: unknown } | null;
    const limit = Number.isInteger(i?.limit) ? (i?.limit as number) : BOT_DB_PAGE_SIZE;
    const offset = Number.isInteger(i?.offset) ? (i?.offset as number) : 0;
    return { botId, table, limit, offset };
  })
  .handler(async ({ data }): Promise<BotDbRowsResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.readBotDbRows(data.botId, data.table, {
      limit: data.limit,
      offset: data.offset,
    });
  });

export const getBotDbUsers = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<BotDbUsersResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.readBotDbUsers(data.botId);
  });

export const saveBotDbCell = createServerFn({ method: "POST" })
  .validator(parseCellInput)
  .handler(async ({ data }): Promise<BotDbWriteResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "edit");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.updateBotDbCell(data.botId, data.table, data.rowId, data.column, data.value);
  });

export const addBotDbRow = createServerFn({ method: "POST" })
  .validator(parseInsertInput)
  .handler(async ({ data }): Promise<BotDbWriteResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "edit");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.insertBotDbRow(data.botId, data.table, data.values);
  });

export const deleteBotDbRow = createServerFn({ method: "POST" })
  .validator(parseRowInput)
  .handler(async ({ data }): Promise<BotDbWriteResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "edit");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.deleteBotDbRow(data.botId, data.table, data.rowId);
  });

/**
 * Exports a whole table as CSV. The `data` grant covers reading and export.
 * A missing table or a bot that never ran returns `ok: false` instead of throwing.
 */
export const exportBotDbCsv = createServerFn({ method: "POST" })
  .validator(parseTableInput)
  .handler(async ({ data }): Promise<BotDbCsvResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "data");
    const store = await import("./bot-data.server");
    return store.exportBotDbCsv(data.botId, data.table);
  });
