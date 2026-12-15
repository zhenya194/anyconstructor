import { describe, expect, it } from "vitest";

import {
  applyDbSchemaChange,
  declaredDbTables,
  MAX_DB_COLUMNS,
  MAX_DB_TABLES,
  parseFlow,
  sanitizeDbTable,
  type DbTable,
} from "@/lib/flow";

function flowWithDb(tables: unknown[], blocks: unknown[] = []) {
  return parseFlow({
    init: [{ id: "d1", type: "db_init", tables }],
    commands: [{ id: "c1", trigger: "command", name: "add", description: "", blocks }],
  });
}

const users: DbTable = { name: "users", columns: [{ name: "name", type: "text" }] };

const insertBlock = (id: string) => ({
  id,
  type: "db_insert",
  table: "users",
  values: [
    { column: "name", value: "x" },
    { column: "score", value: "1" },
  ],
});

const getBlock = (id: string) => ({
  id,
  type: "db_get",
  table: "users",
  column: "score",
  conditions: [{ column: "name", value: "x" }],
  variable: "v",
});

describe("declaredDbTables", () => {
  it("merges the tables of several db_init blocks and keeps the first name", () => {
    const flow = parseFlow({
      init: [
        { id: "d1", type: "db_init", tables: [users] },
        {
          id: "d2",
          type: "db_init",
          tables: [
            { name: "users", columns: [{ name: "other", type: "text" }] },
            { name: "scores", columns: [{ name: "points", type: "integer" }] },
          ],
        },
      ],
    });
    expect(declaredDbTables(flow).map((t) => t.name)).toEqual(["users", "scores"]);
  });
});

describe("sanitizeDbTable", () => {
  it("normalizes identifiers and drops empty or duplicate columns", () => {
    expect(
      sanitizeDbTable({
        name: "my table!",
        columns: [
          { name: "user name", type: "text" },
          { name: "user name", type: "integer" },
          { name: "   ", type: "text" },
          { name: "2nd", type: "text" },
        ],
      }),
    ).toEqual({
      name: "mytable",
      columns: [
        { name: "username", type: "text" },
        { name: "_2nd", type: "text" },
      ],
    });
  });

  it("falls back to text for an unknown type and caps the column count", () => {
    const columns = Array.from({ length: MAX_DB_COLUMNS + 4 }, (_, i) => ({
      name: `c${i}`,
      type: "blob" as "text",
    }));
    const table = sanitizeDbTable({ name: "t", columns });
    expect(table.columns).toHaveLength(MAX_DB_COLUMNS);
    expect(table.columns[0]!.type).toBe("text");
  });
});

describe("undeclared standalone lists and reorders", () => {
  it("renames a table in a flow without standaloneBlocks", () => {
    const flow = flowWithDb([users], [insertBlock("b1")]) as unknown as Record<string, unknown>;
    delete flow["standaloneBlocks"];
    const f = flow as never;
    expect(
      applyDbSchemaChange(f, {
        kind: "replace",
        from: "users",
        table: { name: "members", columns: [{ name: "name", type: "text" }] },
      }),
    ).toBe(true);
    const cmd = (f as { commands: { blocks: { type: string; table?: string }[] }[] }).commands[0]!;
    expect(cmd.blocks[0]!.table).toBe("members");
  });

  it("deletes a table when an init block is not a db_init", () => {
    const flow = parseFlow({
      init: [
        { id: "a1", type: "admin", admins: [{ userId: "1", permissions: [] }] },
        { id: "d1", type: "db_init", tables: [users] },
      ],
    });
    expect(applyDbSchemaChange(flow, { kind: "delete", name: "users" })).toBe(true);
    expect(declaredDbTables(flow)).toEqual([]);
  });

  it("does not treat a pure column reorder as a rename", () => {
    const flow = flowWithDb(
      [
        {
          name: "users",
          columns: [
            { name: "a", type: "text" },
            { name: "b", type: "text" },
          ],
        },
      ],
      [
        {
          id: "i1",
          type: "db_insert",
          table: "users",
          values: [
            { column: "a", value: "1" },
            { column: "b", value: "2" },
          ],
        },
      ],
    );
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "users",
        table: {
          name: "users",
          columns: [
            { name: "b", type: "text" },
            { name: "a", type: "text" },
          ],
        },
      }),
    ).toBe(true);
    const ins = flow.commands[0]!.blocks[0]!;
    if (ins.type !== "db_insert") throw new Error("unexpected");
    expect(ins.values.map((p) => p.column)).toEqual(["a", "b"]);
  });
});

describe("applyDbSchemaChange", () => {
  it("appends a created table to the db_init block", () => {
    const flow = flowWithDb([users]);
    const ok = applyDbSchemaChange(flow, {
      kind: "create",
      table: { name: "scores", columns: [{ name: "points", type: "integer" }] },
    });
    expect(ok).toBe(true);
    expect(declaredDbTables(flow).map((t) => t.name)).toEqual(["users", "scores"]);
  });

  it("creates a db_init block with a layout cell when the flow has none", () => {
    const flow = parseFlow({});
    const ok = applyDbSchemaChange(flow, { kind: "create", table: users });
    expect(ok).toBe(true);
    expect(flow.init).toHaveLength(1);
    const block = flow.init[0]!;
    expect(block.type).toBe("db_init");
    expect(flow.layout[block.id]).toEqual({ c: 0, r: 0 });
  });

  it("refuses a duplicate table name and a table without columns", () => {
    const flow = flowWithDb([users]);
    expect(applyDbSchemaChange(flow, { kind: "create", table: users })).toBe(false);
    expect(
      applyDbSchemaChange(flow, { kind: "create", table: { name: "empty", columns: [] } }),
    ).toBe(false);
    expect(declaredDbTables(flow)).toHaveLength(1);
  });

  it("renames a table and points its DB blocks at the new name", () => {
    const flow = flowWithDb([users], [insertBlock("b1"), getBlock("b2")]);
    const ok = applyDbSchemaChange(flow, {
      kind: "replace",
      from: "users",
      table: { name: "members", columns: [{ name: "name", type: "text" }] },
    });
    expect(ok).toBe(true);
    expect(declaredDbTables(flow).map((t) => t.name)).toEqual(["members"]);
    const blocks = flow.commands[0]!.blocks;
    expect(
      blocks.map((b) => (b.type === "db_insert" || b.type === "db_get" ? b.table : "")),
    ).toEqual(["members", "members"]);
  });

  it("renames columns in the DB blocks and rewrites their pairs", () => {
    const flow = flowWithDb(
      [
        {
          name: "users",
          columns: [
            { name: "name", type: "text" },
            { name: "score", type: "integer" },
          ],
        },
      ],
      [insertBlock("b1"), getBlock("b2")],
    );
    const ok = applyDbSchemaChange(flow, {
      kind: "replace",
      from: "users",
      table: {
        name: "users",
        columns: [
          { name: "title", type: "text" },
          { name: "points", type: "integer" },
        ],
      },
    });
    expect(ok).toBe(true);
    const [ins, get] = flow.commands[0]!.blocks as unknown as [
      { values: { column: string }[] },
      { column: string; conditions: { column: string }[] },
    ];
    expect(ins.values.map((p) => p.column)).toEqual(["title", "points"]);
    expect(get.column).toBe("points");
    expect(get.conditions.map((p) => p.column)).toEqual(["title"]);
  });

  it("refuses to rename a table onto an existing name", () => {
    const flow = flowWithDb([users, { name: "scores", columns: [{ name: "p", type: "text" }] }]);
    const ok = applyDbSchemaChange(flow, {
      kind: "replace",
      from: "users",
      table: { name: "scores", columns: [{ name: "name", type: "text" }] },
    });
    expect(ok).toBe(false);
  });

  it("returns false for a table that is not declared", () => {
    const flow = flowWithDb([users]);
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "ghost",
        table: { name: "ghost", columns: [{ name: "a", type: "text" }] },
      }),
    ).toBe(false);
    expect(applyDbSchemaChange(flow, { kind: "delete", name: "ghost" })).toBe(false);
  });

  it("deletes the declaration from every db_init block", () => {
    const flow = parseFlow({
      init: [
        { id: "d1", type: "db_init", tables: [users] },
        {
          id: "d2",
          type: "db_init",
          tables: [users, { name: "scores", columns: [{ name: "p", type: "text" }] }],
        },
      ],
    });
    expect(applyDbSchemaChange(flow, { kind: "delete", name: "users" })).toBe(true);
    expect(declaredDbTables(flow).map((t) => t.name)).toEqual(["scores"]);
  });

  it("creates a new db_init block when every existing block is full", () => {
    const fullTables = Array.from({ length: MAX_DB_TABLES }, (_, i) => ({
      name: `t${i}`,
      columns: [{ name: "c", type: "text" as const }],
    }));
    const flow = flowWithDb(fullTables);
    expect(
      applyDbSchemaChange(flow, {
        kind: "create",
        table: { name: "extra", columns: [{ name: "c", type: "text" }] },
      }),
    ).toBe(true);
    expect(flow.init.filter((b) => b.type === "db_init")).toHaveLength(2);
  });

  it("renames tables inside nested and standalone blocks and updates every DB block kind", () => {
    const flow = parseFlow({
      init: [{ id: "d1", type: "db_init", tables: [users] }],
      standaloneBlocks: [
        {
          id: "s1",
          type: "db_delete",
          table: "users",
          conditions: [{ column: "name", value: "x" }],
        },
      ],
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [
            {
              id: "f1",
              type: "fsm_if",
              step: "s",
              blocks: [
                {
                  id: "u1",
                  type: "db_update",
                  table: "users",
                  values: [{ column: "name", value: "y" }],
                  conditions: [{ column: "name", value: "x" }],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "users",
        table: { name: "users", columns: [{ name: "title", type: "text" }] },
      }),
    ).toBe(true);
    const standalone = flow.standaloneBlocks![0] as { conditions: { column: string }[] };
    expect(standalone.conditions[0]!.column).toBe("title");
    const nested = (
      flow.commands[0]!.blocks[0] as {
        blocks: { values: { column: string }[]; conditions: { column: string }[] }[];
      }
    ).blocks[0]!;
    expect(nested.values[0]!.column).toBe("title");
    expect(nested.conditions[0]!.column).toBe("title");
  });

  it("drops duplicate declarations from the other db_init blocks on replace", () => {
    const flow = parseFlow({
      init: [
        { id: "d1", type: "db_init", tables: [users] },
        { id: "d2", type: "db_init", tables: [users] },
      ],
    });
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "users",
        table: { name: "users", columns: [{ name: "name", type: "text" }] },
      }),
    ).toBe(true);
    expect(declaredDbTables(flow).map((t) => t.name)).toEqual(["users"]);
  });

  it("rejects empty replace tables and accepts a no-op replace", () => {
    const flow = flowWithDb([users]);
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "users",
        table: { name: "", columns: [{ name: "a", type: "text" }] },
      }),
    ).toBe(false);
    expect(
      applyDbSchemaChange(flow, {
        kind: "replace",
        from: "users",
        table: { name: "users", columns: [{ name: "name", type: "text" }] },
      }),
    ).toBe(true);
  });
});
