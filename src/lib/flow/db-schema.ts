/**
 * Table schema of the flow, edited from the «Данные» sidebar tab.
 *
 * The tables of a bot are declared by the `db_init` block of the «Инициализация»
 * section; the bot creates them with `CREATE TABLE IF NOT EXISTS` when it starts.
 * The Data panel therefore edits the flow, not the running SQLite file: the
 * changes are undoable, saved with the project and survive the next deploy.
 * These helpers are pure (they mutate only the flow object they are given).
 */
import { DB_COLUMN_TYPES, MAX_DB_COLUMNS, MAX_DB_TABLES } from "./constants";
import { newInitBlock } from "./factory";
import { appendCell, blockFootprint, blockPixelSize, nestedBlocks, placedItems } from "./grid";
import { normalizeDbName } from "./normalize";
import type { Block, DbPair, DbTable, Flow, InitBlock } from "./types";

/** DB blocks that name a table and its columns. */
type TableBlock = Extract<Block, { table: string }>;

function isTableBlock(b: Block): b is TableBlock {
  return (
    b.type === "db_insert" ||
    b.type === "db_get" ||
    b.type === "db_update" ||
    b.type === "db_delete"
  );
}

/** Every block of the flow, including the ones nested in containers. */
function eachBlock(flow: Flow, visit: (b: Block) => void): void {
  const walk = (blocks: Block[]) => {
    for (const b of blocks) {
      visit(b);
      const nested = nestedBlocks(b);
      if (nested) walk(nested);
    }
  };
  for (const command of flow.commands) walk(command.blocks);
  walk(flow.standaloneBlocks ?? []);
}

/** Declared tables, merged across `db_init` blocks; the first declaration of a name wins. */
export function declaredDbTables(flow: Flow): DbTable[] {
  const out: DbTable[] = [];
  const seen = new Set<string>();
  for (const block of flow.init) {
    if (block.type !== "db_init") continue;
    for (const table of block.tables) {
      const name = table.name.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push(table);
    }
  }
  return out;
}

/**
 * A table ready for the flow: SQLite identifiers only, known column types only,
 * duplicate or empty columns dropped, capped at the block limits.
 */
export function sanitizeDbTable(table: DbTable): DbTable {
  const seen = new Set<string>();
  const columns: DbTable["columns"] = [];
  for (const column of table.columns) {
    const name = normalizeDbName(column.name);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    columns.push({
      name,
      type: (DB_COLUMN_TYPES as readonly string[]).includes(column.type) ? column.type : "text",
    });
    if (columns.length >= MAX_DB_COLUMNS) break;
  }
  return { name: normalizeDbName(table.name), columns };
}

/**
 * What the Data panel can do to the schema:
 * - `create` appends a table to the «База данных» init block (the block is
 *   created on the plane when the flow has none yet);
 * - `replace` renames a table and/or rewrites its columns; table and column
 *   references in the DB blocks follow the rename;
 * - `delete` drops the declaration, so the next bot start no longer creates it.
 */
export type DbSchemaChange =
  | { kind: "create"; table: DbTable }
  | { kind: "replace"; from: string; table: DbTable }
  | { kind: "delete"; name: string };

/** Applies a change to `flow` in place. Returns false when nothing changed. */
export function applyDbSchemaChange(flow: Flow, change: DbSchemaChange): boolean {
  if (change.kind === "create") return createTable(flow, sanitizeDbTable(change.table));
  if (change.kind === "delete") return deleteTable(flow, change.name);
  return replaceTable(flow, change.from, sanitizeDbTable(change.table));
}

function createTable(flow: Flow, table: DbTable): boolean {
  if (!table.name || table.columns.length === 0) return false;
  if (declaredDbTables(flow).some((t) => t.name === table.name)) return false;
  const block = flow.init.find(
    (b): b is Extract<InitBlock, { type: "db_init" }> =>
      b.type === "db_init" && b.tables.length < MAX_DB_TABLES,
  );
  if (block) {
    block.tables.push(table);
    return true;
  }
  // No room left in an existing block: start a new init block, placed after the others.
  const created = newInitBlock("db_init") as InitBlock;
  if (created.type !== "db_init") return false;
  created.tables = [table];
  const taken = placedItems(
    flow.init,
    flow.layout,
    (x) => blockFootprint(x, flow.layout),
    (x) => blockPixelSize(x, flow.layout),
  );
  flow.layout[created.id] = appendCell(taken, blockFootprint(created, flow.layout));
  flow.init.push(created);
  return true;
}

function replaceTable(flow: Flow, from: string, table: DbTable): boolean {
  if (!table.name || table.columns.length === 0) return false;
  if (from !== table.name && declaredDbTables(flow).some((t) => t.name === table.name))
    return false;
  const block = flow.init.find(
    (b): b is Extract<InitBlock, { type: "db_init" }> =>
      b.type === "db_init" && b.tables.some((t) => t.name === from),
  );
  if (!block) return false;
  const index = block.tables.findIndex((t) => t.name === from);
  const previous = block.tables[index]!;
  block.tables[index] = table;
  // A renamed table must be declared once, so drop stale duplicates elsewhere.
  for (const other of flow.init) {
    if (other.type !== "db_init" || other === block) continue;
    other.tables = other.tables.filter((t) => t.name !== table.name);
  }
  renameReferences(flow, from, table.name, columnRenames(previous, table));
  return true;
}

function deleteTable(flow: Flow, name: string): boolean {
  let removed = false;
  for (const block of flow.init) {
    if (block.type !== "db_init") continue;
    const left = block.tables.filter((t) => t.name !== name);
    if (left.length === block.tables.length) continue;
    block.tables = left;
    removed = true;
  }
  return removed;
}

/** Old column name → new name for columns renamed in place (by position). */
function columnRenames(previous: DbTable, next: DbTable): Map<string, string> {
  const map = new Map<string, string>();
  const names = new Set(next.columns.map((c) => c.name));
  previous.columns.forEach((column, i) => {
    const renamed = next.columns[i];
    if (!renamed || renamed.name === column.name) return;
    // A column that still exists under its old name was not renamed but reordered.
    if (names.has(column.name)) return;
    map.set(column.name, renamed.name);
  });
  return map;
}

/** Points the DB blocks at the new table/column names. */
function renameReferences(
  flow: Flow,
  from: string,
  to: string,
  columns: Map<string, string>,
): void {
  if (columns.size === 0 && from === to) return;
  const pairs = (list: DbPair[]) => {
    for (const pair of list) pair.column = columns.get(pair.column) ?? pair.column;
  };
  eachBlock(flow, (block) => {
    if (!isTableBlock(block) || block.table !== from) return;
    block.table = to;
    if (block.type === "db_get") {
      block.column = columns.get(block.column) ?? block.column;
      pairs(block.conditions);
    } else if (block.type === "db_insert" || block.type === "db_update") {
      pairs(block.values);
      if (block.type === "db_update") pairs(block.conditions);
    } else {
      pairs(block.conditions);
    }
  });
}
