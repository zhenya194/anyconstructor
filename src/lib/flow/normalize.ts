import type {
  AdminEntry,
  AdminPermission,
  Block,
  BlockType,
  Cell,
  CommandBlock,
  DbColumnType,
  DbPair,
  DbTable,
  Flow,
  Footprint,
  InitBlock,
  InitBlockType,
  InlineButton,
  Layout,
  PlacedItem,
  Platform,
} from "./types";
import {
  ADMIN_PERMISSION_KEYS,
  DB_COLUMN_TYPES,
  MAX_ADMINS,
  MAX_DB_COLUMNS,
  MAX_DB_PAIRS,
  MAX_DB_TABLES,
  MAX_POLL_OPTIONS,
  MAX_SELECT_OPTIONS,
  MAX_USER_ID,
  MAX_VARIABLE_NAME,
  MAX_STEP_NAME,
  MIN_POLL_OPTIONS,
  MIN_SELECT_OPTIONS,
  REACTION_EMOJIS,
} from "./constants";
import {
  blockFootprint,
  commandFootprint,
  findFreeCell,
  firstFreeCell,
  INIT_SECTION_ID,
  initSectionFootprint,
  nestedBlocks,
  syncFlowOrder,
} from "./grid";
import {
  clampDelay,
  DEFAULT_NEW_BLOCK_LABELS,
  normalizeCommand,
  uid,
  type NewBlockLabels,
} from "./factory";

const ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set<string>(ADMIN_PERMISSION_KEYS);

const INIT_BLOCK_TYPES: ReadonlySet<string> = new Set<InitBlockType>([
  "admin",
  "commands_menu",
  "db_init",
]);

/** True for bot-level init blocks (the «Инициализация» section), false for command blocks. */
export function isInitBlock(b: Block | InitBlock): b is InitBlock {
  return INIT_BLOCK_TYPES.has(b.type);
}

/** True when a palette/drop payload names an init block type. */
export function isInitBlockType(t: string): t is InitBlockType {
  return INIT_BLOCK_TYPES.has(t);
}

/** Finds a block by id, descending into nested container lists. */
export function findBlockDeep(blocks: Block[], id: string): Block | undefined {
  for (const b of blocks) {
    if (b.id === id) return b;
    const nested = nestedBlocks(b);
    if (nested) {
      const found = findBlockDeep(nested, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** Removes a block by id from anywhere in the tree; tells which list held it and at what index. */
export function extractBlockDeep(
  blocks: Block[],
  id: string,
): { block: Block; index: number; list: Block[] } | null {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.id === id) {
      blocks.splice(i, 1);
      return { block: b, index: i, list: blocks };
    }
    const nested = nestedBlocks(b);
    if (nested) {
      const found = extractBlockDeep(nested, id);
      if (found) return found;
    }
  }
  return null;
}

/** True when `id` is `b` itself or sits inside its nested blocks (guards against move cycles). */
export function blockContainsId(b: Block, id: string): boolean {
  if (b.id === id) return true;
  return nestedBlocks(b)?.some((x) => blockContainsId(x, id)) ?? false;
}

/** Normalizes a user id: digits only, max 20. */
export function normalizeUserId(id: string): string {
  return id.replace(/\D/g, "").slice(0, MAX_USER_ID);
}

/** Clamps a quiz correct-option index into the option list. */
export function clampQuizCorrect(correct: number, optionCount: number): number {
  const n = Math.round(Number.isFinite(correct) ? correct : 0);
  return Math.min(Math.max(0, n), Math.max(0, optionCount - 1));
}

/** Normalizes a variable name: latin/digits/underscore, max 32 chars. */
export function normalizeVariableName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, "").slice(0, MAX_VARIABLE_NAME);
}

/** Normalizes a dialog step name: collapsed whitespace, trimmed, max 64 chars. */
export function normalizeStepName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_STEP_NAME);
}

/** Normalizes an embed accent color to "#rrggbb" (empty when it isn't one). */
export function normalizeHexColor(color: string): string {
  const s = color.trim();
  const m = /^#?([0-9a-fA-F]{6})$/.exec(s);
  return m ? `#${m[1]!.toLowerCase()}` : "";
}

/** Dialog-step (FSM) block kinds: offered on Telegram only. */
const FSM_BLOCK_TYPES: ReadonlySet<string> = new Set([
  "fsm_set",
  "fsm_reset",
  "fsm_if",
  "fsm_listen",
]);

/** Blocks the palette offers on the given platform (codegen skips the rest). */
export function blockSupportedOn(type: BlockType, platform: Platform): boolean {
  if (platform === "telegram") {
    return type !== "embed" && type !== "set_role" && type !== "select_menu";
  }
  // Discord has no reply keyboard, quiz polls, a Telegram-style command menu or dialog steps.
  return (
    type !== "reply_keyboard" &&
    type !== "remove_keyboard" &&
    type !== "quiz" &&
    !FSM_BLOCK_TYPES.has(type)
  );
}

/** Init blocks the palette offers on the given platform. */
export function initBlockSupportedOn(type: InitBlockType, platform: Platform): boolean {
  if (platform === "discord") return type !== "commands_menu";
  return true;
}

/**
 * Drops blocks the target platform cannot run (nested blocks included) and
 * re-lays out the rest. Used when a flow/template made for one platform is
 * reused on the other one.
 */
export function filterFlowForPlatform(flow: Flow, platform: Platform): Flow {
  const keep = (blocks: Block[]): Block[] =>
    blocks
      .filter((b) => blockSupportedOn(b.type, platform))
      .map((b) => {
        const nested = nestedBlocks(b);
        if (nested) nested.splice(0, nested.length, ...keep(nested));
        return b;
      });

  const clone = structuredClone(flow);
  for (const c of clone.commands) c.blocks = keep(c.blocks);
  clone.init = clone.init.filter((b) => initBlockSupportedOn(b.type, platform));
  return parseFlow(clone);
}

/** Normalizes a SQLite identifier (table/column): latin/digits/underscore, never starts with a digit. */
export function normalizeDbName(name: string): string {
  return normalizeVariableName(name).replace(/^(\d)/, "_$1");
}

function toInlineButtons(raw: unknown, labels: NewBlockLabels): InlineButton[] {
  if (!Array.isArray(raw)) return [{ label: labels.button(1), kind: "callback", value: "" }];
  return raw.map((b) => {
    if (typeof b === "string") return { label: b, kind: "callback" as const, value: "" };
    const o = b as Record<string, unknown>;
    return {
      label: typeof o["label"] === "string" ? o["label"] : "",
      kind: o["kind"] === "url" ? ("url" as const) : ("callback" as const),
      value: typeof o["value"] === "string" ? o["value"] : "",
    };
  });
}

function toKeyboardRows(raw: unknown, labels: NewBlockLabels): string[][] {
  if (!Array.isArray(raw) || raw.length === 0) return [[labels.button(1)]];
  const rows = raw
    .map((r) => (Array.isArray(r) ? r.filter((c): c is string => typeof c === "string") : []))
    .filter((r) => r.length > 0);
  return rows.length > 0 ? rows : [[labels.button(1)]];
}

function toPollOptions(raw: unknown, labels: NewBlockLabels): string[] {
  const opts = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  const clamped = opts.slice(0, MAX_POLL_OPTIONS);
  while (clamped.length < MIN_POLL_OPTIONS) clamped.push(labels.option(clamped.length + 1));
  return clamped;
}

/** Select-menu options: 1–25 entries (the Discord limit). */
function toSelectOptions(raw: unknown, labels: NewBlockLabels): string[] {
  const opts = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  const clamped = opts.slice(0, MAX_SELECT_OPTIONS);
  while (clamped.length < MIN_SELECT_OPTIONS) clamped.push(labels.option(clamped.length + 1));
  return clamped;
}

function toAdminPermissions(raw: unknown): AdminPermission[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw.filter((p): p is AdminPermission => typeof p === "string" && ADMIN_PERMISSION_SET.has(p)),
    ),
  ];
}

function toAdminEntries(raw: unknown): AdminEntry[] {
  if (!Array.isArray(raw)) return [{ userId: "", permissions: [] }];
  const admins = raw.slice(0, MAX_ADMINS).map((a) => {
    const o = (a ?? {}) as Record<string, unknown>;
    const uidRaw =
      typeof o["userId"] === "string" || typeof o["userId"] === "number" ? String(o["userId"]) : "";
    return {
      userId: normalizeUserId(uidRaw),
      permissions: toAdminPermissions(o["permissions"]),
    };
  });
  return admins.length > 0 ? admins : [{ userId: "", permissions: [] }];
}

function toDbPairs(raw: unknown): DbPair[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_DB_PAIRS).map((p) => {
    const o = (p ?? {}) as Record<string, unknown>;
    return {
      column: normalizeDbName(typeof o["column"] === "string" ? o["column"] : ""),
      value: typeof o["value"] === "string" ? o["value"] : "",
    };
  });
}

function toDbTables(raw: unknown): DbTable[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_DB_TABLES).map((t) => {
    const o = (t ?? {}) as Record<string, unknown>;
    const columns = (Array.isArray(o["columns"]) ? o["columns"] : [])
      .slice(0, MAX_DB_COLUMNS)
      .map((c) => {
        const co = (c ?? {}) as Record<string, unknown>;
        const type =
          typeof co["type"] === "string" &&
          (DB_COLUMN_TYPES as readonly string[]).includes(co["type"])
            ? (co["type"] as DbColumnType)
            : "text";
        return { name: normalizeDbName(typeof co["name"] === "string" ? co["name"] : ""), type };
      });
    return {
      name: normalizeDbName(typeof o["name"] === "string" ? o["name"] : ""),
      columns: columns.length > 0 ? columns : [{ name: "", type: "text" as const }],
    };
  });
}

/** Command names for the Telegram menu: normalized, deduped, empties dropped. */
function toCommandNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .map((n) => normalizeCommand(typeof n === "string" ? n : ""))
        .filter((n): n is string => n.length > 0),
    ),
  ];
}

/** Nested block lists keep command blocks only; stray init blocks are dropped. */
function normalizeBlockList(raw: unknown, labels: NewBlockLabels): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b) => normalizeBlock(b as Record<string, unknown>, labels))
    .filter((b): b is Block => b !== null && !isInitBlock(b));
}

function normalizeBlock(
  raw: Record<string, unknown>,
  labels: NewBlockLabels,
): Block | InitBlock | null {
  const id = typeof raw["id"] === "string" ? raw["id"] : uid();
  switch (raw["type"]) {
    case "message":
      return { id, type: "message", text: typeof raw["text"] === "string" ? raw["text"] : "" };
    // Flows saved before typed buttons: "buttons" was a plain string[].
    case "buttons":
      return {
        id,
        type: "buttons",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        buttons: toInlineButtons(raw["buttons"], labels),
      };
    case "reply_keyboard":
      return {
        id,
        type: "reply_keyboard",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        rows: toKeyboardRows(raw["rows"], labels),
        resize: raw["resize"] !== false,
        oneTime: raw["oneTime"] === true,
        placeholder: typeof raw["placeholder"] === "string" ? raw["placeholder"] : "",
      };
    case "remove_keyboard":
      return {
        id,
        type: "remove_keyboard",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
      };
    case "select_menu":
      return {
        id,
        type: "select_menu",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        placeholder: typeof raw["placeholder"] === "string" ? raw["placeholder"] : "",
        options: toSelectOptions(raw["options"], labels),
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
      };
    case "poll":
      return {
        id,
        type: "poll",
        question: typeof raw["question"] === "string" ? raw["question"] : "",
        options: toPollOptions(raw["options"], labels),
      };
    case "quiz": {
      const options = toPollOptions(raw["options"], labels);
      return {
        id,
        type: "quiz",
        question: typeof raw["question"] === "string" ? raw["question"] : "",
        options,
        correct: clampQuizCorrect(Number(raw["correct"]), options.length),
        explanation: typeof raw["explanation"] === "string" ? raw["explanation"] : "",
      };
    }
    case "reaction": {
      const emoji =
        typeof raw["emoji"] === "string" &&
        (REACTION_EMOJIS as readonly string[]).includes(raw["emoji"])
          ? raw["emoji"]
          : REACTION_EMOJIS[0];
      return { id, type: "reaction", emoji, big: raw["big"] === true };
    }
    case "ask":
      return {
        id,
        type: "ask",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
      };
    case "set_variable":
      return {
        id,
        type: "set_variable",
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
        value: typeof raw["value"] === "string" ? raw["value"] : "",
      };
    case "pin_message":
      return { id, type: "pin_message" };
    case "delete_message":
      return {
        id,
        type: "delete_message",
        target: raw["target"] === "user" ? ("user" as const) : ("bot_last" as const),
      };
    case "http_request":
      return {
        id,
        type: "http_request",
        method: raw["method"] === "POST" ? "POST" : "GET",
        url: typeof raw["url"] === "string" ? raw["url"] : "",
        body: typeof raw["body"] === "string" ? raw["body"] : "",
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
      };
    case "goto":
      return {
        id,
        type: "goto",
        command: normalizeCommand(typeof raw["command"] === "string" ? raw["command"] : ""),
      };
    case "delay":
      return { id, type: "delay", seconds: clampDelay(Number(raw["seconds"])) };
    case "fsm_set":
      return {
        id,
        type: "fsm_set",
        step: normalizeStepName(typeof raw["step"] === "string" ? raw["step"] : ""),
      };
    case "fsm_reset":
      return { id, type: "fsm_reset" };
    case "fsm_if":
      return {
        id,
        type: "fsm_if",
        step: normalizeStepName(typeof raw["step"] === "string" ? raw["step"] : ""),
        blocks: normalizeBlockList(raw["blocks"], labels),
      };
    case "fsm_listen":
      return {
        id,
        type: "fsm_listen",
        step: normalizeStepName(typeof raw["step"] === "string" ? raw["step"] : ""),
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
        blocks: normalizeBlockList(raw["blocks"], labels),
      };
    case "admin":
      return {
        id,
        type: "admin",
        admins: toAdminEntries(raw["admins"]),
      };
    case "admin_if":
      return {
        id,
        type: "admin_if",
        blocks: normalizeBlockList(raw["blocks"], labels),
      };
    case "commands_menu":
      return {
        id,
        type: "commands_menu",
        all: raw["all"] === true,
        commands: toCommandNames(raw["commands"]),
      };
    case "db_init":
      return { id, type: "db_init", tables: toDbTables(raw["tables"]) };
    case "db_insert":
      return {
        id,
        type: "db_insert",
        table: normalizeDbName(typeof raw["table"] === "string" ? raw["table"] : ""),
        values: toDbPairs(raw["values"]),
      };
    case "db_get":
      return {
        id,
        type: "db_get",
        table: normalizeDbName(typeof raw["table"] === "string" ? raw["table"] : ""),
        column: normalizeDbName(typeof raw["column"] === "string" ? raw["column"] : ""),
        conditions: toDbPairs(raw["conditions"]),
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
      };
    case "db_update":
      return {
        id,
        type: "db_update",
        table: normalizeDbName(typeof raw["table"] === "string" ? raw["table"] : ""),
        values: toDbPairs(raw["values"]),
        conditions: toDbPairs(raw["conditions"]),
      };
    case "db_delete":
      return {
        id,
        type: "db_delete",
        table: normalizeDbName(typeof raw["table"] === "string" ? raw["table"] : ""),
        conditions: toDbPairs(raw["conditions"]),
      };
    case "embed":
      return {
        id,
        type: "embed",
        title: typeof raw["title"] === "string" ? raw["title"] : "",
        description: typeof raw["description"] === "string" ? raw["description"] : "",
        color: normalizeHexColor(typeof raw["color"] === "string" ? raw["color"] : ""),
      };
    case "set_role":
      return {
        id,
        type: "set_role",
        action: raw["action"] === "remove" ? ("remove" as const) : ("give" as const),
        roleId: normalizeUserId(typeof raw["roleId"] === "string" ? raw["roleId"] : ""),
      };
    // Removed kinds (media, image, location, contact, chat_action) and unknowns are dropped.
    default:
      return null;
  }
}

function toCell(raw: unknown): Cell | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const c = o["c"];
  const r = o["r"];
  if (typeof c !== "number" || typeof r !== "number") return null;
  if (!Number.isFinite(c) || !Number.isFinite(r)) return null;
  const clamp = (n: number) => Math.min(1024, Math.max(0, Math.round(n)));
  return { c: clamp(c), r: clamp(r) };
}

function toLayout(raw: unknown): Layout {
  const out: Layout = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const cell = toCell(v);
    if (cell) out[id] = cell;
  }
  return out;
}

/** Gives every item a cell: saved ones win (collisions pushed aside), missing ones fill in reading order. */
function placeList<T extends { id: string }>(
  items: T[],
  layout: Layout,
  sizeOf: (x: T) => Footprint,
  taken: PlacedItem[],
): void {
  for (const it of items) {
    const size = sizeOf(it);
    const want = layout[it.id] ?? firstFreeCell(taken, size);
    const pos = findFreeCell(taken, want, size);
    layout[it.id] = pos;
    taken.push({ id: it.id, pos, size });
  }
}

function placeBlocks(blocks: Block[], layout: Layout): void {
  // Container-block children are not placed on the cell lattice — they are
  // auto-stacked vertically, so only top-level blocks get cells.
  placeList(blocks, layout, (x) => blockFootprint(x, layout), []);
}

/** Assigns cells to unplaced items, resolves collisions, drops stale ids and sorts by cell. */
function normalizeLayout(f: Flow): void {
  const known = new Set<string>([INIT_SECTION_ID]);
  // Nested children are excluded on purpose: their layout entries are stale and get dropped.
  for (const c of f.commands) known.add(c.id);
  for (const b of f.init) known.add(b.id);
  for (const c of f.commands) for (const b of c.blocks) known.add(b.id);
  for (const id of Object.keys(f.layout)) if (!known.has(id)) delete f.layout[id];

  for (const c of f.commands) placeBlocks(c.blocks, f.layout);
  placeList(f.init, f.layout, () => ({ cw: 1, ch: 1 }), []);

  const initSize = initSectionFootprint(f.init, f.layout);
  const taken: PlacedItem[] = [{ id: INIT_SECTION_ID, pos: f.initPos, size: initSize }];
  placeList(f.commands, f.layout, (c) => commandFootprint(c, f.layout), taken);

  syncFlowOrder(f);
}

export function parseFlow(raw: unknown, labels: NewBlockLabels = DEFAULT_NEW_BLOCK_LABELS): Flow {
  const f = raw as {
    init?: unknown;
    layout?: unknown;
    initPos?: unknown;
    commands?: {
      id?: string;
      trigger?: string;
      name?: string;
      description?: string;
      blocks?: unknown[];
    }[];
  } | null;
  const init: InitBlock[] = [];
  if (f && Array.isArray(f.init)) {
    for (const b of f.init) {
      const n = normalizeBlock(b as Record<string, unknown>, labels);
      if (n && isInitBlock(n)) init.push(n);
    }
  }
  const commands: CommandBlock[] =
    f && Array.isArray(f.commands)
      ? f.commands.map((c) => {
          const blocks: Block[] = [];
          for (const b of Array.isArray(c.blocks) ? c.blocks : []) {
            const n = normalizeBlock(b as Record<string, unknown>, labels);
            if (!n) continue;
            // Flows saved before standalone init: admin blocks lived inside commands.
            if (isInitBlock(n)) {
              init.push(n);
              continue;
            }
            blocks.push(n);
          }
          return {
            id: typeof c.id === "string" ? c.id : uid(),
            trigger: c.trigger === "message" ? ("message" as const) : ("command" as const),
            name: typeof c.name === "string" ? c.name.trim() : "",
            description: typeof c.description === "string" ? c.description : "",
            blocks,
          };
        })
      : [];
  const flow: Flow = {
    commands,
    init,
    layout: toLayout(f?.layout),
    initPos: toCell(f?.initPos) ?? { c: 0, r: 0 },
  };
  normalizeLayout(flow);
  return flow;
}
