import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BotDbRowsResult, BotDbTablesResult } from "../lib/bot-data";

// The store resolves `data/hosting` from cwd at import; point it at a temp root.
const ROOT = mkdtempSync(path.join(tmpdir(), "anyconstructor-bot-data-"));
process.env["ANYCONSTRUCTOR_HOSTING_DIR"] = ROOT;

const store = await import("../lib/bot-data.server");

const BOT = "bot-1";
const EMPTY_BOT = "bot-2";
const DB_FILE = path.join(ROOT, "bots", BOT, "bot.db");
let db: DatabaseSync;

beforeAll(() => {
  mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, age INTEGER);
    CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT);
  `);
  db.prepare("INSERT INTO users (name, age) VALUES (?, ?)").run("Ann", 30);
  db.prepare("INSERT INTO users (name, age) VALUES (?, ?)").run("Bob", null);
  db.prepare("INSERT INTO messages (text) VALUES (?)").run("hello");
});

afterAll(() => {
  db.close();
  rmSync(ROOT, { recursive: true, force: true });
  delete process.env["ANYCONSTRUCTOR_HOSTING_DIR"];
});

describe("bot database file", () => {
  it("resolves the file next to the hosted bot", () => {
    expect(store.botDbPath(BOT)).toBe(DB_FILE);
    expect(store.botDbExists(BOT)).toBe(true);
    expect(store.botDbExists(EMPTY_BOT)).toBe(false);
  });

  it("lists the tables with columns and row counts", () => {
    const result = store.listBotDbTables(BOT) as BotDbTablesResult;
    expect(result.exists).toBe(true);
    expect(result.tables.map((t) => t.name)).toEqual(["messages", "users"]);
    const users = result.tables.find((t) => t.name === "users")!;
    expect(users.rowCount).toBe(2);
    expect(users.columns.map((c) => c.name)).toEqual(["id", "name", "age"]);
    expect(users.columns[0]).toMatchObject({ name: "id", type: "integer", primaryKey: true });
  });

  it("reports a bot without a database instead of throwing", () => {
    expect(store.listBotDbTables(EMPTY_BOT)).toEqual({ exists: false, tables: [] });
    expect(store.readBotDbRows(EMPTY_BOT, "users")).toMatchObject({ exists: false, rows: [] });
    expect(store.readBotDbUsers(EMPTY_BOT)).toEqual({ users: [] });
    expect(store.updateBotDbCell(EMPTY_BOT, "users", 1, "name", "x")).toEqual({ ok: false });
    expect(store.insertBotDbRow(EMPTY_BOT, "users", { name: "x" })).toEqual({ ok: false });
    expect(store.deleteBotDbRow(EMPTY_BOT, "users", 1)).toEqual({ ok: false });
  });

  it("reads rows newest first with pagination metadata", () => {
    const page = store.readBotDbRows(BOT, "users", { limit: 1, offset: 0 }) as BotDbRowsResult;
    expect(page.exists).toBe(true);
    expect(page.total).toBe(2);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]!.values["name"]).toBe("Bob");
    // A null cell stays null so the UI can render a dash.
    expect(page.rows[0]!.values["age"]).toBeNull();

    const second = store.readBotDbRows(BOT, "users", { limit: 1, offset: 1 });
    expect(second.rows[0]!.values["name"]).toBe("Ann");
  });

  it("ignores tables that are not in the database", () => {
    expect(store.readBotDbRows(BOT, "missing").rows).toEqual([]);
    expect(store.updateBotDbCell(BOT, "missing", 1, "name", "x")).toEqual({ ok: false });
  });

  it("clamps the page size", () => {
    expect(store.readBotDbRows(BOT, "users", { limit: 0, offset: -5 })).toMatchObject({
      limit: 1,
      offset: 0,
    });
    expect(store.readBotDbRows(BOT, "users", { limit: 100_000 }).limit).toBe(200);
  });

  it("updates one cell of one row", () => {
    const before = store.readBotDbRows(BOT, "users");
    const row = before.rows.find((r) => r.values["name"] === "Ann")!;
    expect(store.updateBotDbCell(BOT, "users", row.rowId, "name", "Anna")).toEqual({ ok: true });
    const after = store.readBotDbRows(BOT, "users");
    expect(after.rows.find((r) => r.rowId === row.rowId)!.values["name"]).toBe("Anna");
    // Unknown columns are rejected, not injected into the SQL.
    expect(store.updateBotDbCell(BOT, "users", row.rowId, "nope; DROP TABLE users", "x")).toEqual({
      ok: false,
    });
  });

  it("inserts rows and skips unknown columns", () => {
    expect(
      store.insertBotDbRow(BOT, "users", { name: "Cara", age: 20, unknown: "ignored" }),
    ).toEqual({ ok: true });
    const page = store.readBotDbRows(BOT, "users");
    expect(page.rows[0]!.values["name"]).toBe("Cara");
    expect(page.rows[0]!.values["unknown"]).toBeUndefined();
    expect(store.insertBotDbRow(BOT, "users", {})).toEqual({ ok: false });
    expect(store.insertBotDbRow(BOT, "users", { unknown: "x" })).toEqual({ ok: false });
  });

  it("deletes rows by rowid", () => {
    const page = store.readBotDbRows(BOT, "users");
    const row = page.rows[0]!;
    expect(store.deleteBotDbRow(BOT, "users", row.rowId)).toEqual({ ok: true });
    expect(store.readBotDbRows(BOT, "users").rows.some((r) => r.rowId === row.rowId)).toBe(false);
    expect(store.deleteBotDbRow(BOT, "users", row.rowId)).toEqual({ ok: false });
  });

  it("groups user-like tables for the users view", () => {
    const result = store.readBotDbUsers(BOT);
    expect(result.users.map((u) => u.table)).toEqual(["users"]);
    expect(result.users[0]!.columns.map((c) => c.name)).toContain("name");
    expect(result.users[0]!.rows.length).toBeGreaterThan(0);
  });

  it("recognises user table names", () => {
    expect(store.isUserTable("users")).toBe(true);
    expect(store.isUserTable("bot_users")).toBe(true);
    expect(store.isUserTable("members")).toBe(true);
    expect(store.isUserTable("пользователи")).toBe(true);
    expect(store.isUserTable("messages")).toBe(false);
  });
});
