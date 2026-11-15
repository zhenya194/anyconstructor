export type MessageBlock = { id: string; type: "message"; text: string };

/** Bot platform: codegen, palette gating and command prefix depend on it. */
export type Platform = "telegram" | "discord";

/** Discord-only rich embed: title, description and an optional "#rrggbb" accent color. */
export type EmbedBlock = {
  id: string;
  type: "embed";
  title: string;
  description: string;
  color: string;
};

/** Gives or removes a Discord role from the user who triggered the handler. */
export type SetRoleBlock = {
  id: string;
  type: "set_role";
  action: "give" | "remove";
  /** Discord role snowflake (up to 20 digits). */
  roleId: string;
};

/** Inline keyboard button: "callback" posts data back to the bot, "url" opens a link. */
export type InlineButtonKind = "callback" | "url";
export type InlineButton = { label: string; kind: InlineButtonKind; value: string };
export type ButtonsBlock = { id: string; type: "buttons"; text: string; buttons: InlineButton[] };

/** ReplyKeyboardMarkup: custom keyboard under the message input field, one row per array. */
export type ReplyKeyboardBlock = {
  id: string;
  type: "reply_keyboard";
  text: string;
  rows: string[][];
  resize: boolean;
  oneTime: boolean;
  placeholder: string;
};
/** ReplyKeyboardRemove: hides the custom keyboard. */
export type RemoveKeyboardBlock = { id: string; type: "remove_keyboard"; text: string };

export type PollBlock = { id: string; type: "poll"; question: string; options: string[] };

/** Quiz poll (sendPoll type=quiz): one correct option and an optional explanation. */
export type QuizBlock = {
  id: string;
  type: "quiz";
  question: string;
  options: string[];
  /** Index of the correct option. */
  correct: number;
  explanation: string;
};

/** Emoji reaction on the triggering user message (setMessageReaction). */
export type ReactionBlock = { id: string; type: "reaction"; emoji: string; big: boolean };

/** Prompts the user for a reply and stores it in a variable. */
export type AskBlock = { id: string; type: "ask"; text: string; variable: string };

/** Writes a text (with {variable} substitution) into a variable. */
export type SetVariableBlock = {
  id: string;
  type: "set_variable";
  variable: string;
  value: string;
};

/** Pins the last message the bot sent earlier in the same handler run. */
export type PinMessageBlock = { id: string; type: "pin_message" };

/** What a «Удалить сообщение» block removes: the bot's last message or the user's own. */
export type MessageTarget = "bot_last" | "user";

export type DeleteMessageBlock = { id: string; type: "delete_message"; target: MessageTarget };

/** Calls an external endpoint and optionally stores the response body in a variable. */
export type HttpRequestBlock = {
  id: string;
  type: "http_request";
  method: "GET" | "POST";
  url: string;
  body: string;
  variable: string;
};

/** Jumps to the blocks of another command in the same flow. */
export type GotoBlock = { id: string; type: "goto"; command: string };

export type DelayBlock = { id: string; type: "delay"; seconds: number };

/**
 * FSM-style dialog blocks (Telegram only): the bot remembers which step of a
 * multi-step dialogue each user is currently at. Names in the UI avoid FSM jargon.
 */

/** Remembers that the user has moved to the given dialog step. */
export type FsmSetBlock = { id: string; type: "fsm_set"; step: string };

/** Forgets the user's current dialog step (back to the initial state). */
export type FsmResetBlock = { id: string; type: "fsm_reset" };

/** Runs the inner blocks only when the user is on the given dialog step. */
export type FsmIfBlock = { id: string; type: "fsm_if"; step: string; blocks: Block[] };

/** Handles any incoming message while the user is on the given step; optionally saves it. */
export type FsmListenBlock = {
  id: string;
  type: "fsm_listen";
  step: string;
  /** Optional variable that receives the incoming message text. */
  variable: string;
  blocks: Block[];
};

/** What a bot administrator is allowed to do. */
export type AdminPermission =
  "broadcast" | "manage_users" | "moderation" | "stats" | "settings" | "content";

/** Capability toggle buttons for the admin block editor. */
export const ADMIN_PERMISSIONS: readonly { key: AdminPermission; label: string }[] = [
  { key: "broadcast", label: "Рассылка" },
  { key: "manage_users", label: "Пользователи" },
  { key: "moderation", label: "Модерация" },
  { key: "stats", label: "Статистика" },
  { key: "settings", label: "Настройки" },
  { key: "content", label: "Контент" },
];

/** One administrator: a user id plus what they are allowed to do. */
export type AdminEntry = { userId: string; permissions: AdminPermission[] };

/** Registers bot administrators by user id (bot initialization). */
export type AdminBlock = {
  id: string;
  type: "admin";
  admins: AdminEntry[];
};

/** Runs the inner blocks only when the triggering user is a registered admin. */
export type AdminIfBlock = {
  id: string;
  type: "admin_if";
  blocks: Block[];
};

/** Slash commands shown in the Telegram command menu (setMyCommands). */
export type CommandsMenuBlock = {
  id: string;
  type: "commands_menu";
  /** true = every slash command of the flow («Все команды»). */
  all: boolean;
  /** Command names without a slash, used when `all` is false. */
  commands: string[];
};

/** Column type of a table created by the DB init block (SQLite affinity). */
export type DbColumnType = "text" | "integer" | "real";
export const DB_COLUMN_TYPES: readonly DbColumnType[] = ["text", "integer", "real"];

export type DbColumn = { name: string; type: DbColumnType };
export type DbTable = { name: string; columns: DbColumn[] };

/** Creates the bot's SQLite tables when the bot starts (bot initialization). */
export type DbInitBlock = { id: string; type: "db_init"; tables: DbTable[] };

/** One «столбец → значение» pair: an INSERT/UPDATE value or a WHERE condition. */
export type DbPair = { column: string; value: string };

/** INSERT INTO … — appends a row. */
export type DbInsertBlock = { id: string; type: "db_insert"; table: string; values: DbPair[] };

/** SELECT … — stores the found value into a variable (empty column = the row's first column). */
export type DbGetBlock = {
  id: string;
  type: "db_get";
  table: string;
  column: string;
  conditions: DbPair[];
  variable: string;
};

/** UPDATE … SET — changes the matching rows. */
export type DbUpdateBlock = {
  id: string;
  type: "db_update";
  table: string;
  values: DbPair[];
  conditions: DbPair[];
};

/** DELETE FROM … — removes the matching rows (no conditions = every row). */
export type DbDeleteBlock = { id: string; type: "db_delete"; table: string; conditions: DbPair[] };

export type Block =
  | MessageBlock
  | ButtonsBlock
  | PollBlock
  | QuizBlock
  | DelayBlock
  | ReplyKeyboardBlock
  | RemoveKeyboardBlock
  | ReactionBlock
  | AskBlock
  | SetVariableBlock
  | PinMessageBlock
  | DeleteMessageBlock
  | HttpRequestBlock
  | GotoBlock
  | AdminIfBlock
  | FsmSetBlock
  | FsmResetBlock
  | FsmIfBlock
  | FsmListenBlock
  | DbInsertBlock
  | DbGetBlock
  | DbUpdateBlock
  | DbDeleteBlock
  | EmbedBlock
  | SetRoleBlock;
export type BlockType = Block["type"];

/** Bot-level blocks that live outside commands (the «Инициализация» section). */
export type InitBlock = AdminBlock | CommandsMenuBlock | DbInitBlock;
export type InitBlockType = InitBlock["type"];

/** What starts a handler: a /slash command or a specific incoming message. */
export type TriggerKind = "command" | "message";
export type CommandBlock = {
  id: string;
  trigger: TriggerKind;
  /** Command name without a slash for "command"; the matched message text for "message". */
  name: string;
  description: string;
  blocks: Block[];
};
export type Flow = { commands: CommandBlock[]; init: InitBlock[]; layout: Layout; initPos: Cell };

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Integer lattice coordinates of an item's top-left cell. */
export type Cell = { c: number; r: number };

/** Visual placement of cards and blocks on the grid: item id → cell. */
export type Layout = Record<string, Cell>;

/** A block tile as it sits on its container's grid. */
export type PlacedItem = { id: string; pos: Cell; size: Footprint };

/** How many cells an item covers. */
export type Footprint = { cw: number; ch: number };

/** Leaf block tile size in plane px. */
export const TILE_W = 320;
export const TILE_H = 380;
/** Gap between tiles; the lattice pitch is the tile plus the gap. */
export const TILE_GAP = 16;
export const CELL_W = TILE_W + TILE_GAP;
export const CELL_H = TILE_H + TILE_GAP;

/** Card chrome around a container's inner grid. */
export const CARD_PAD = 24;
export const CARD_HEADER_H = 120;
export const CARD_FOOTER_H = 64;
export const INIT_HEADER_H = 96;
export const ADMIN_IF_HEADER_H = 56;
export const ADMIN_IF_FOOTER_H = 64;

/** Pseudo-id of the «Инициализация» card when it acts as a plane obstacle. */
const INIT_SECTION_ID = "__init__";

const cellKey = (c: number, r: number) => `${c},${r}`;

/** Cells covered by `taken`, ignoring `selfId`. */
function busyCells(taken: Iterable<PlacedItem>, selfId?: string): Set<string> {
  const busy = new Set<string>();
  for (const it of taken) {
    if (selfId !== undefined && it.id === selfId) continue;
    for (let dc = 0; dc < it.size.cw; dc++) {
      for (let dr = 0; dr < it.size.ch; dr++) busy.add(cellKey(it.pos.c + dc, it.pos.r + dr));
    }
  }
  return busy;
}

function fits(busy: Set<string>, cell: Cell, size: Footprint): boolean {
  if (cell.c < 0 || cell.r < 0) return false;
  for (let dc = 0; dc < size.cw; dc++) {
    for (let dr = 0; dr < size.ch; dr++) {
      if (busy.has(cellKey(cell.c + dc, cell.r + dr))) return false;
    }
  }
  return true;
}

/** True when `size` at `cell` covers no taken cell (ignoring `selfId`). */
export function isFreeCell(
  taken: Iterable<PlacedItem>,
  cell: Cell,
  size: Footprint,
  selfId?: string,
): boolean {
  return fits(busyCells(taken, selfId), cell, size);
}

/** Nearest cell to `want` where `size` fits: the cell itself, else the closest free one. */
export function findFreeCell(
  taken: Iterable<PlacedItem>,
  want: Cell,
  size: Footprint,
  selfId?: string,
): Cell {
  const busy = busyCells(taken, selfId);
  if (fits(busy, want, size)) return want;
  const dist2 = (x: Cell) => (x.c - want.c) ** 2 + (x.r - want.r) ** 2;
  for (let d = 1; d < 128; d++) {
    const ring: Cell[] = [];
    for (let dc = -d; dc <= d; dc++) {
      ring.push({ c: want.c + dc, r: want.r - d });
      ring.push({ c: want.c + dc, r: want.r + d });
    }
    for (let dr = -d + 1; dr <= d - 1; dr++) {
      ring.push({ c: want.c - d, r: want.r + dr });
      ring.push({ c: want.c + d, r: want.r + dr });
    }
    ring.sort((a, b) => dist2(a) - dist2(b));
    for (const cell of ring) {
      if (fits(busy, cell, size)) return cell;
    }
  }
  return want;
}

/** First free cell in reading order — auto-layout for items without a saved cell. */
export function firstFreeCell(taken: Iterable<PlacedItem>, size: Footprint): Cell {
  const busy = busyCells(taken);
  for (let r = 0; r < 256; r++) {
    for (let c = 0; c < 256; c++) {
      const cell = { c, r };
      if (fits(busy, cell, size)) return cell;
    }
  }
  return { c: 0, r: 0 };
}

/** Item list in placed form, ready for occupancy math. */
export function placedItems<T extends { id: string }>(
  items: T[],
  layout: Layout,
  sizeOf: (x: T) => Footprint,
): PlacedItem[] {
  return items.map((x) => ({ id: x.id, pos: layout[x.id] ?? { c: 0, r: 0 }, size: sizeOf(x) }));
}

/** Bounding size of a grid holding `items`, in cells (at least 1×1). */
export function gridExtent(items: Iterable<{ pos: Cell; size: Footprint }>): {
  cols: number;
  rows: number;
} {
  let cols = 1;
  let rows = 1;
  for (const it of items) {
    cols = Math.max(cols, it.pos.c + it.size.cw);
    rows = Math.max(rows, it.pos.r + it.size.ch);
  }
  return { cols, rows };
}

/** Pixel size of a grid's content area (tiles plus the gaps between them). */
export function gridPixelSize(extent: { cols: number; rows: number }): { w: number; h: number } {
  return { w: extent.cols * CELL_W - TILE_GAP, h: extent.rows * CELL_H - TILE_GAP };
}

function toFootprint(w: number, h: number): Footprint {
  return { cw: Math.max(1, Math.ceil(w / CELL_W)), ch: Math.max(1, Math.ceil(h / CELL_H)) };
}

/** Blocks that wrap a nested block grid: «Если админ» and the dialog-step blocks. */
export type ContainerBlock = AdminIfBlock | FsmIfBlock | FsmListenBlock;

/** True when a block holds a nested block list of its own. */
export function isContainerBlock(b: Block | InitBlock): b is ContainerBlock {
  return b.type === "admin_if" || b.type === "fsm_if" || b.type === "fsm_listen";
}

/** The nested block list of a container block; null for leaf blocks. */
export function nestedBlocks(b: Block | InitBlock): Block[] | null {
  return isContainerBlock(b) ? b.blocks : null;
}

/** Rendered size of a block tile: a leaf is one cell, containers wrap their inner grid. */
export function blockPixelSize(b: Block | InitBlock, layout: Layout): { w: number; h: number } {
  const nested = nestedBlocks(b);
  if (!nested) return { w: TILE_W, h: TILE_H };
  const inner = gridPixelSize(
    gridExtent(placedItems(nested, layout, (x) => blockFootprint(x, layout))),
  );
  return {
    w: CARD_PAD * 2 + inner.w,
    h: ADMIN_IF_HEADER_H + inner.h + ADMIN_IF_FOOTER_H + CARD_PAD,
  };
}

export function blockFootprint(b: Block | InitBlock, layout: Layout): Footprint {
  const s = blockPixelSize(b, layout);
  return toFootprint(s.w, s.h);
}

/** Rendered size of a command card on the plane. */
export function commandPixelSize(cmd: CommandBlock, layout: Layout): { w: number; h: number } {
  const inner = gridPixelSize(
    gridExtent(placedItems(cmd.blocks, layout, (x) => blockFootprint(x, layout))),
  );
  return {
    w: CARD_PAD * 2 + inner.w,
    h: CARD_HEADER_H + inner.h + CARD_FOOTER_H + CARD_PAD * 2,
  };
}

export function commandFootprint(cmd: CommandBlock, layout: Layout): Footprint {
  const s = commandPixelSize(cmd, layout);
  return toFootprint(s.w, s.h);
}

/** Rendered size of the «Инициализация» card on the plane. */
export function initSectionPixelSize(init: InitBlock[], layout: Layout): { w: number; h: number } {
  const inner = gridPixelSize(gridExtent(placedItems(init, layout, () => ({ cw: 1, ch: 1 }))));
  return {
    w: CARD_PAD * 2 + inner.w,
    h: INIT_HEADER_H + inner.h + CARD_FOOTER_H + CARD_PAD * 2,
  };
}

export function initSectionFootprint(init: InitBlock[], layout: Layout): Footprint {
  const s = initSectionPixelSize(init, layout);
  return toFootprint(s.w, s.h);
}

/** Keeps item arrays in execution order: reading order of their grid cells. */
export function syncFlowOrder(f: Flow): void {
  const cmp = (a: { id: string }, b: { id: string }) => {
    const pa = f.layout[a.id] ?? { c: 0, r: 0 };
    const pb = f.layout[b.id] ?? { c: 0, r: 0 };
    return pa.r - pb.r || pa.c - pb.c;
  };
  const sortBlocks = (blocks: Block[]) => {
    blocks.sort(cmp);
    for (const b of blocks) {
      const nested = nestedBlocks(b);
      if (nested) sortBlocks(nested);
    }
  };
  f.commands.sort(cmp);
  f.init.sort(cmp);
  for (const c of f.commands) sortBlocks(c.blocks);
}

/** Telegram accepts 2–10 poll answer options. */
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;

/** Reasonable UI caps for reply keyboard rows (Telegram itself is more permissive). */
export const MAX_KB_ROWS = 10;
export const MAX_KB_ROW_BUTTONS = 8;

/** Max length of the message text a "message" trigger matches. */
export const MAX_TRIGGER_TEXT = 256;

/** Emoji available for a reaction block (Telegram setMessageReaction accepts a fixed set). */
export const REACTION_EMOJIS = ["👍", "❤", "🔥", "👏", "😁", "🎉", "😮", "😢", "🤔"] as const;

/** Identifiers for stored variables: latin letters, digits, underscore, max 32 chars. */
export const MAX_VARIABLE_NAME = 32;

/** Max length of a dialog step name (the FSM blocks). */
export const MAX_STEP_NAME = 64;

/** Telegram/Discord user ids are numeric (Discord snowflakes reach 20 digits). */
export const MAX_USER_ID = 20;

/** Reasonable cap on admins registered by one admin block. */
export const MAX_ADMINS = 10;

/** Caps for the SQLite tables/columns of the DB init block. */
export const MAX_DB_TABLES = 10;
export const MAX_DB_COLUMNS = 16;

/** Cap for one insert/update values list or one conditions list of a DB block. */
export const MAX_DB_PAIRS = 8;

const ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set(ADMIN_PERMISSIONS.map((p) => p.key));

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
    return type !== "embed" && type !== "set_role";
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

/** Normalizes a SQLite identifier (table/column): latin/digits/underscore, never starts with a digit. */
export function normalizeDbName(name: string): string {
  return normalizeVariableName(name).replace(/^(\d)/, "_$1");
}

function toInlineButtons(raw: unknown): InlineButton[] {
  if (!Array.isArray(raw)) return [{ label: "Кнопка 1", kind: "callback", value: "" }];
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

function toKeyboardRows(raw: unknown): string[][] {
  if (!Array.isArray(raw) || raw.length === 0) return [["Кнопка 1"]];
  const rows = raw
    .map((r) => (Array.isArray(r) ? r.filter((c): c is string => typeof c === "string") : []))
    .filter((r) => r.length > 0);
  return rows.length > 0 ? rows : [["Кнопка 1"]];
}

function toPollOptions(raw: unknown): string[] {
  const opts = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  const clamped = opts.slice(0, MAX_POLL_OPTIONS);
  while (clamped.length < MIN_POLL_OPTIONS) clamped.push(`Вариант ${clamped.length + 1}`);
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
function normalizeBlockList(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b) => normalizeBlock(b as Record<string, unknown>))
    .filter((b): b is Block => b !== null && !isInitBlock(b));
}

function normalizeBlock(raw: Record<string, unknown>): Block | InitBlock | null {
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
        buttons: toInlineButtons(raw["buttons"]),
      };
    case "reply_keyboard":
      return {
        id,
        type: "reply_keyboard",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        rows: toKeyboardRows(raw["rows"]),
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
    case "poll":
      return {
        id,
        type: "poll",
        question: typeof raw["question"] === "string" ? raw["question"] : "",
        options: toPollOptions(raw["options"]),
      };
    case "quiz": {
      const options = toPollOptions(raw["options"]);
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
        blocks: normalizeBlockList(raw["blocks"]),
      };
    case "fsm_listen":
      return {
        id,
        type: "fsm_listen",
        step: normalizeStepName(typeof raw["step"] === "string" ? raw["step"] : ""),
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
        blocks: normalizeBlockList(raw["blocks"]),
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
        blocks: normalizeBlockList(raw["blocks"]),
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
  for (const b of blocks) {
    const nested = nestedBlocks(b);
    if (nested) placeBlocks(nested, layout);
  }
  placeList(blocks, layout, (x) => blockFootprint(x, layout), []);
}

/** Assigns cells to unplaced items, resolves collisions, drops stale ids and sorts by cell. */
function normalizeLayout(f: Flow): void {
  const known = new Set<string>([INIT_SECTION_ID]);
  const remember = (b: Block | InitBlock) => {
    known.add(b.id);
    const nested = nestedBlocks(b);
    if (nested) for (const x of nested) remember(x);
  };
  for (const b of f.init) remember(b);
  for (const c of f.commands) {
    known.add(c.id);
    for (const b of c.blocks) remember(b);
  }
  for (const id of Object.keys(f.layout)) if (!known.has(id)) delete f.layout[id];

  for (const c of f.commands) placeBlocks(c.blocks, f.layout);
  placeList(f.init, f.layout, () => ({ cw: 1, ch: 1 }), []);

  const initSize = initSectionFootprint(f.init, f.layout);
  const taken: PlacedItem[] = [{ id: INIT_SECTION_ID, pos: f.initPos, size: initSize }];
  placeList(f.commands, f.layout, (c) => commandFootprint(c, f.layout), taken);

  syncFlowOrder(f);
}

export function parseFlow(raw: unknown): Flow {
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
      const n = normalizeBlock(b as Record<string, unknown>);
      if (n && isInitBlock(n)) init.push(n);
    }
  }
  const commands: CommandBlock[] =
    f && Array.isArray(f.commands)
      ? f.commands.map((c) => {
          const blocks: Block[] = [];
          for (const b of Array.isArray(c.blocks) ? c.blocks : []) {
            const n = normalizeBlock(b as Record<string, unknown>);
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

export function newBlock(type: BlockType): Block {
  const id = uid();
  switch (type) {
    case "message":
      return { id, type, text: "" };
    case "buttons":
      return { id, type, text: "", buttons: [{ label: "Кнопка 1", kind: "callback", value: "" }] };
    case "poll":
      return { id, type, question: "", options: ["Вариант 1", "Вариант 2"] };
    case "quiz":
      return {
        id,
        type,
        question: "",
        options: ["Вариант 1", "Вариант 2"],
        correct: 0,
        explanation: "",
      };
    case "reaction":
      return { id, type, emoji: REACTION_EMOJIS[0], big: false };
    case "ask":
      return { id, type, text: "", variable: "" };
    case "set_variable":
      return { id, type, variable: "", value: "" };
    case "pin_message":
      return { id, type };
    case "delete_message":
      return { id, type, target: "bot_last" };
    case "http_request":
      return { id, type, method: "GET", url: "", body: "", variable: "" };
    case "goto":
      return { id, type, command: "" };
    case "delay":
      return { id, type, seconds: 1 };
    case "fsm_set":
      return { id, type, step: "" };
    case "fsm_reset":
      return { id, type };
    case "fsm_if":
      return { id, type, step: "", blocks: [] };
    case "fsm_listen":
      return { id, type, step: "", variable: "", blocks: [] };
    case "reply_keyboard":
      return {
        id,
        type,
        text: "",
        rows: [["Кнопка 1"]],
        resize: true,
        oneTime: false,
        placeholder: "",
      };
    case "remove_keyboard":
      return { id, type, text: "" };
    case "admin_if":
      return { id, type, blocks: [] };
    case "db_insert":
      return { id, type, table: "", values: [{ column: "", value: "" }] };
    case "db_get":
      return {
        id,
        type,
        table: "",
        column: "",
        conditions: [{ column: "", value: "" }],
        variable: "",
      };
    case "db_update":
      return {
        id,
        type,
        table: "",
        values: [{ column: "", value: "" }],
        conditions: [{ column: "", value: "" }],
      };
    case "db_delete":
      return { id, type, table: "", conditions: [{ column: "", value: "" }] };
    case "embed":
      return { id, type, title: "", description: "", color: "" };
    case "set_role":
      return { id, type, action: "give", roleId: "" };
  }
}

/** New bot-level init block for the «Инициализация» section. */
export function newInitBlock(type: InitBlockType): InitBlock {
  const id = uid();
  switch (type) {
    case "admin":
      return { id, type, admins: [{ userId: "", permissions: [] }] };
    case "commands_menu":
      return { id, type, all: true, commands: [] };
    case "db_init":
      return { id, type, tables: [{ name: "", columns: [{ name: "", type: "text" }] }] };
  }
}

/** Normalizes a command name: lowercase latin/digits/underscore, max 32 chars, no leading "/" or "!". */
export function normalizeCommand(name: string): string {
  return name
    .replace(/^[!/]+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 32);
}

/** Clamps a delay to 1–60 seconds. */
export function clampDelay(n: number): number {
  return Math.min(60, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));
}

/** Clamps poll option count to the Telegram limit. */
export function clampPollOptionCount(n: number): number {
  return Math.min(MAX_POLL_OPTIONS, Math.max(MIN_POLL_OPTIONS, n));
}
