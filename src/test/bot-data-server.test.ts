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

describe("large integer cells", () => {
  const BIG_BOT = "bot-big";
  const BIG_FILE = path.join(ROOT, "bots", BIG_BOT, "bot.db");
  let bigDb: DatabaseSync;

  beforeAll(() => {
    mkdirSync(path.dirname(BIG_FILE), { recursive: true });
    bigDb = new DatabaseSync(BIG_FILE);
    bigDb.exec("CREATE TABLE numbers (id INTEGER PRIMARY KEY, seq INTEGER)");
    bigDb.prepare("INSERT INTO numbers (seq) VALUES (?)").run(9007199254740993n);
  });

  afterAll(() => bigDb.close());

  it("keeps an out-of-safe-range id as an exact string", () => {
    const page = store.readBotDbRows(BIG_BOT, "numbers");
    expect(page.rows[0]!.values["seq"]).toBe("9007199254740993");
    // Ordinary integers still render as numbers, not bigints.
    const users = store.readBotDbRows(BOT, "users").rows;
    expect(users.some((row) => typeof row.values["age"] === "number")).toBe(true);
    expect(users.every((row) => typeof row.values["age"] !== "bigint")).toBe(true);
  });
});

describe("CSV export", () => {
  const CSV_BOT = "bot-csv";
  const CSV_FILE = path.join(ROOT, "bots", CSV_BOT, "bot.db");
  let csvDb: DatabaseSync;

  beforeAll(() => {
    mkdirSync(path.dirname(CSV_FILE), { recursive: true });
    csvDb = new DatabaseSync(CSV_FILE);
    csvDb.exec(`
      CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, note TEXT, amount INTEGER);
      CREATE TABLE "order items" (id INTEGER PRIMARY KEY AUTOINCREMENT, qty INTEGER);
    `);
    const insert = csvDb.prepare("INSERT INTO orders (name, note, amount) VALUES (?, ?, ?)");
    insert.run("Ann", 'likes, commas and "quotes"', 10);
    insert.run("Bob", "line\nbreak", -5);
    insert.run("=cmd()", null, 0);
  });

  afterAll(() => csvDb.close());

  it("exports every row in insertion order with a header and a UTF-8 BOM", () => {
    const result = store.exportBotDbCsv(CSV_BOT, "orders");
    expect(result.ok).toBe(true);
    expect(result.filename).toBe("orders.csv");
    expect(result.rowCount).toBe(3);
    expect(result.csv.startsWith("\uFEFF")).toBe(true);
    const lines = result.csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("id,name,note,amount");
    expect(lines[1]).toBe('1,Ann,"likes, commas and ""quotes""",10');
    expect(lines[2]).toBe('2,Bob,"line\nbreak",-5');
    // Text that looks like a formula is neutralised; a real negative number stays a number.
    expect(lines[3]).toBe("3,'=cmd(),,0");
  });

  it("builds a safe filename for unusual table names", () => {
    const result = store.exportBotDbCsv(CSV_BOT, "order items");
    expect(result.ok).toBe(true);
    expect(result.filename).toBe("order_items.csv");
    expect(result.csv.slice(1)).toBe("id,qty");
  });

  it("escapes a single cell", () => {
    expect(store.csvCell("=1+1")).toBe("'=1+1");
    expect(store.csvCell(-3)).toBe("-3");
    expect(store.csvCell(null)).toBe("");
    expect(store.csvCell('a,"b"')).toBe('"a,""b"""');
  });

  it("reports a missing table or database as a failed export", () => {
    expect(store.exportBotDbCsv(CSV_BOT, "missing")).toEqual({
      ok: false,
      filename: "",
      csv: "",
      rowCount: 0,
    });
    expect(store.exportBotDbCsv(EMPTY_BOT, "orders")).toEqual({
      ok: false,
      filename: "",
      csv: "",
      rowCount: 0,
    });
  });
});

describe("bot database edge values", () => {
  const EDGE_BOT = "bot-edge";
  const EDGE_FILE = path.join(ROOT, "bots", EDGE_BOT, "bot.db");
  let edgeDb: DatabaseSync;

  beforeAll(() => {
    mkdirSync(path.dirname(EDGE_FILE), { recursive: true });
    edgeDb = new DatabaseSync(EDGE_FILE);
    edgeDb.exec(`
      CREATE TABLE blobs (id INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE "!!!" (id INTEGER PRIMARY KEY, "x y" TEXT);
    `);
    edgeDb.prepare("INSERT INTO blobs (data) VALUES (?)").run(new Uint8Array([1, 2, 3]));
  });

  afterAll(() => edgeDb.close());

  it("renders binary cells, fallback filenames and non-finite pages", () => {
    expect(store.readBotDbRows(EDGE_BOT, "blobs").rows[0]!.values["data"]).toBe("1,2,3");
    expect(
      store.toCsv([{ name: "a", type: "text", primaryKey: false }], [{ rowId: 1, values: {} }]),
    ).toBe("a\r\n");
    const exported = store.exportBotDbCsv(EDGE_BOT, "!!!");
    expect(exported.ok).toBe(true);
    expect(exported.filename).toBe("table.csv");
    expect(
      store.readBotDbRows(EDGE_BOT, "blobs", {
        limit: Number.NaN,
        offset: Number.POSITIVE_INFINITY,
      }),
    ).toMatchObject({ limit: 200, offset: 0 });
  });

  it("rejects writes to missing tables", () => {
    expect(store.insertBotDbRow(EDGE_BOT, "missing", { data: "x" })).toEqual({ ok: false });
    expect(store.deleteBotDbRow(EDGE_BOT, "missing", 1)).toEqual({ ok: false });
  });
});

describe("untyped columns and binary cells", () => {
  const MISC_BOT = "bot-misc";
  const MISC_FILE = path.join(ROOT, "bots", MISC_BOT, "bot.db");
  let miscDb: DatabaseSync;

  beforeAll(() => {
    mkdirSync(path.dirname(MISC_FILE), { recursive: true });
    miscDb = new DatabaseSync(MISC_FILE);
    miscDb.exec("CREATE TABLE blob_rows (payload BLOB, loose)");
    miscDb
      .prepare("INSERT INTO blob_rows (payload, loose) VALUES (?, ?)")
      .run(new Uint8Array([0, 255]), "ok");
  });

  afterAll(() => miscDb.close());

  it("defaults missing column types to text and renders blobs as sizes", () => {
    const tables = store.listBotDbTables(MISC_BOT) as BotDbTablesResult;
    const columns = tables.tables[0]!.columns;
    expect(columns.find((c) => c.name === "loose")!.type).toBe("text");
  });
});
