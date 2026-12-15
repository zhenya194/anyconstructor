import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";
import { appError } from "@/lib/errors";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

const db = vi.hoisted(() => ({
  currentSessionUser: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
}));

vi.mock("@/lib/db.server", () => db);

const store = vi.hoisted(() => ({
  listBotDbTables: vi.fn(),
  readBotDbRows: vi.fn(),
  readBotDbUsers: vi.fn(),
  updateBotDbCell: vi.fn(),
  insertBotDbRow: vi.fn(),
  deleteBotDbRow: vi.fn(),
  exportBotDbCsv: vi.fn(),
}));

vi.mock("@/lib/bot-data.server", () => store);

const {
  addBotDbRow,
  deleteBotDbRow,
  exportBotDbCsv,
  getBotDbRows,
  getBotDbUsers,
  listBotDbTables,
  saveBotDbCell,
} = await import("../lib/bot-data");

beforeEach(() => {
  vi.clearAllMocks();
  db.currentSessionUser.mockReturnValue({ id: "u1" });
  db.requireBotAccess.mockReturnValue({ role: "editor" });
  db.requireBotCapability.mockReturnValue({ role: "editor" });
  store.listBotDbTables.mockReturnValue({ exists: true, tables: [] });
  store.readBotDbRows.mockReturnValue({ exists: true, rows: [] });
  store.readBotDbUsers.mockReturnValue({ users: [] });
  store.updateBotDbCell.mockReturnValue({ ok: true });
  store.insertBotDbRow.mockReturnValue({ ok: true });
  store.deleteBotDbRow.mockReturnValue({ ok: true });
  store.exportBotDbCsv.mockReturnValue({ ok: true, filename: "users.csv", csv: "x", rowCount: 0 });
});

describe("listBotDbTables", () => {
  it("returns the tables of a bot the user can see", async () => {
    await expect(callServerFn(listBotDbTables, { botId: "b1" })).resolves.toEqual({
      exists: true,
      tables: [],
    });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "data");
  });

  it("rejects a missing session and a malformed bot id", async () => {
    db.currentSessionUser.mockReturnValue(null);
    expect(await errorCodeOf(listBotDbTables, { botId: "b1" })).toBe("unauthorized");
    db.currentSessionUser.mockReturnValue({ id: "u1" });
    expect(await errorCodeOf(listBotDbTables, {})).toBe("invalidBotId");
    expect(await errorCodeOf(listBotDbTables, { botId: "" })).toBe("invalidBotId");
  });
});

describe("getBotDbRows", () => {
  it("passes the page window to the store", async () => {
    await callServerFn(getBotDbRows, { botId: "b1", table: "users", limit: 10, offset: 20 });
    expect(store.readBotDbRows).toHaveBeenCalledWith("b1", "users", { limit: 10, offset: 20 });
  });

  it("uses the default page when the client sends no window", async () => {
    await callServerFn(getBotDbRows, { botId: "b1", table: "users" });
    expect(store.readBotDbRows).toHaveBeenCalledWith("b1", "users", { limit: 50, offset: 0 });
  });

  it("rejects an empty or oversized table name", async () => {
    expect(await errorCodeOf(getBotDbRows, { botId: "b1", table: "  " })).toBe("invalidBotId");
    expect(await errorCodeOf(getBotDbRows, { botId: "b1", table: "x".repeat(129) })).toBe(
      "invalidBotId",
    );
  });
});

describe("getBotDbUsers", () => {
  it("reads the user groups", async () => {
    await expect(callServerFn(getBotDbUsers, { botId: "b1" })).resolves.toEqual({ users: [] });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "data");
  });
});

describe("saveBotDbCell", () => {
  it("writes only with the edit capability", async () => {
    const input = { botId: "b1", table: "users", rowId: 3, column: "name", value: "Ann" };
    await expect(callServerFn(saveBotDbCell, input)).resolves.toEqual({ ok: true });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "edit");
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "data");
    expect(store.updateBotDbCell).toHaveBeenCalledWith("b1", "users", 3, "name", "Ann");
  });

  it("propagates the permission error", async () => {
    db.requireBotCapability.mockImplementation(() => {
      throw appError("permissionDenied");
    });
    expect(
      await errorCodeOf(saveBotDbCell, {
        botId: "b1",
        table: "users",
        rowId: 1,
        column: "a",
        value: "b",
      }),
    ).toBe("permissionDenied");
    expect(store.updateBotDbCell).not.toHaveBeenCalled();
  });

  it("accepts null values and rejects a non-positive row id", async () => {
    await callServerFn(saveBotDbCell, {
      botId: "b1",
      table: "users",
      rowId: 2,
      column: "name",
      value: null,
    });
    expect(store.updateBotDbCell).toHaveBeenCalledWith("b1", "users", 2, "name", null);
    expect(
      await errorCodeOf(saveBotDbCell, {
        botId: "b1",
        table: "users",
        rowId: 0,
        column: "a",
        value: "b",
      }),
    ).toBe("invalidBotId");
  });
});

describe("addBotDbRow", () => {
  it("keeps only object values and passes them to the store", async () => {
    await expect(
      callServerFn(addBotDbRow, {
        botId: "b1",
        table: "users",
        values: { name: "Ann", age: 3, bad: { nested: true } },
      }),
    ).resolves.toEqual({ ok: true });
    expect(store.insertBotDbRow).toHaveBeenCalledWith("b1", "users", {
      name: "Ann",
      age: 3,
      bad: null,
    });
  });

  it("sends an empty map for malformed values", async () => {
    await callServerFn(addBotDbRow, { botId: "b1", table: "users", values: "nope" });
    expect(store.insertBotDbRow).toHaveBeenCalledWith("b1", "users", {});
  });
});

describe("deleteBotDbRow", () => {
  it("deletes a row for an editor", async () => {
    await expect(
      callServerFn(deleteBotDbRow, { botId: "b1", table: "users", rowId: 5 }),
    ).resolves.toEqual({
      ok: true,
    });
    expect(store.deleteBotDbRow).toHaveBeenCalledWith("b1", "users", 5);
  });
});

describe("exportBotDbCsv", () => {
  it("exports a table for anyone who can read the bot", async () => {
    await expect(callServerFn(exportBotDbCsv, { botId: "b1", table: "users" })).resolves.toEqual({
      ok: true,
      filename: "users.csv",
      csv: "x",
      rowCount: 0,
    });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "data");
    expect(store.exportBotDbCsv).toHaveBeenCalledWith("b1", "users");
  });

  it("rejects a missing session and a bad table name", async () => {
    db.currentSessionUser.mockReturnValue(null);
    expect(await errorCodeOf(exportBotDbCsv, { botId: "b1", table: "users" })).toBe("unauthorized");
    db.currentSessionUser.mockReturnValue({ id: "u1" });
    expect(await errorCodeOf(exportBotDbCsv, { botId: "b1", table: "  " })).toBe("invalidBotId");
    expect(store.exportBotDbCsv).not.toHaveBeenCalled();
  });
});

describe("validator edge values", () => {
  it("normalizes null inputs, long text, array values and numeric row ids", async () => {
    expect(await errorCodeOf(listBotDbTables, null)).toBe("invalidBotId");
    expect(await errorCodeOf(getBotDbRows, { botId: "b1", table: 5 })).toBe("invalidBotId");
    await callServerFn(addBotDbRow, {
      botId: "b1",
      table: "users",
      values: { "": "x", ["k".repeat(129)]: "y", name: "z".repeat(10_001) },
    });
    expect(store.insertBotDbRow).toHaveBeenCalledWith("b1", "users", {
      name: "z".repeat(10_000),
    });
    await callServerFn(addBotDbRow, { botId: "b1", table: "users", values: ["x"] });
    expect(store.insertBotDbRow).toHaveBeenLastCalledWith("b1", "users", {});
    await callServerFn(saveBotDbCell, {
      botId: "b1",
      table: "users",
      rowId: "7",
      column: 5,
      value: Number.NaN,
    }).catch(() => undefined);
    await callServerFn(saveBotDbCell, {
      botId: "b1",
      table: "users",
      rowId: "7",
      column: "name",
      value: Number.NaN,
    });
    expect(store.updateBotDbCell).toHaveBeenCalledWith("b1", "users", 7, "name", null);
  });
});

describe("missing session on every handler", () => {
  it("rejects unauthenticated reads and writes", async () => {
    db.currentSessionUser.mockReturnValue(null);
    expect(await errorCodeOf(getBotDbRows, { botId: "b1", table: "users" })).toBe("unauthorized");
    expect(await errorCodeOf(getBotDbUsers, { botId: "b1" })).toBe("unauthorized");
    expect(
      await errorCodeOf(saveBotDbCell, {
        botId: "b1",
        table: "users",
        rowId: 1,
        column: "name",
        value: "x",
      }),
    ).toBe("unauthorized");
    expect(
      await errorCodeOf(addBotDbRow, { botId: "b1", table: "users", values: { name: "x" } }),
    ).toBe("unauthorized");
    expect(await errorCodeOf(deleteBotDbRow, { botId: "b1", table: "users", rowId: 1 })).toBe(
      "unauthorized",
    );
  });
});
