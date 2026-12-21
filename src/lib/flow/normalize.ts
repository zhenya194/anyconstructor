import { appError } from "../errors";
import { createLogger } from "../logger";
import type {
  AdminEntry,
  AdminPermission,
  Block,
  BlockType,
  Cell,
  CommandBlock,
  Connection,
  DbColumnType,
  DbPair,
  DbTable,
  Flow,
  Footprint,
  HttpHeader,
  HttpPresetKind,
  HttpRequestBlock,
  InitBlock,
  InitBlockType,
  InlineButton,
  Layout,
  MediaAttachment,
  MediaKind,
  MediaSourceKind,
  MessageSchedule,
  PlacedItem,
  Platform,
  TriggerKind,
} from "./types";
import { HTTP_PRESET_FIELDS, HTTP_PRESET_KINDS } from "./http-presets";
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
  MAX_TRIGGER_TEXT,
  MEDIA_KINDS,
  MEDIA_SOURCE_KINDS,
  MIN_POLL_OPTIONS,
  MIN_SELECT_OPTIONS,
  REACTION_EMOJIS,
} from "./constants";
import {
  blockFootprint,
  blockPixelSize,
  clampCell,
  clampPlaneCell,
  commandFootprint,
  commandPixelSize,
  findDropCell,
  firstFreeCell,
  INIT_SECTION_ID,
  initSectionFootprint,
  initSectionPixelSize,
  nestedBlocks,
  syncFlowOrder,
} from "./grid";
import { clampDelay, DEFAULT_NEW_BLOCK_LABELS, uid, type NewBlockLabels } from "./factory";

const ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set<string>(ADMIN_PERMISSION_KEYS);

/** Telegram caps: poll/quiz question 300, option 100, quiz explanation 200; button label 80. */
const log = createLogger({ component: "flow" });

const MAX_POLL_QUESTION = 300;
const MAX_POLL_OPTION = 100;
const MAX_QUIZ_EXPLANATION = 200;
const MAX_BUTTON_LABEL = 80;
/** Discord select-menu placeholder limit. */
const MAX_SELECT_PLACEHOLDER = 150;
/** Inline url buttons must open something the platforms accept. */
const URL_SCHEME_RE = /^(https?:\/\/|tg:\/\/)/i;
/** Strict variable-name form used by select menus (the value lands in a Python dict). */
const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const INIT_BLOCK_TYPES: ReadonlySet<string> = new Set<InitBlockType>([
  "admin",
  "commands_menu",
  "db_init",
]);

/**
 * Hard ceilings on flow structure. Auto-layout (firstFreeCell/findDropCell) is
 * super-linear in item count, and parseFlow runs on every save and load of a
 * single-threaded server, so a hand-crafted flow must not be able to stall it.
 * Generous for real projects; flows past these bounds are rejected loudly
 * instead of silently dropped.
 */
const MAX_COMMANDS = 300;
const MAX_INIT_BLOCKS = 100;
const MAX_STANDALONE_BLOCKS = 300;
const MAX_TOTAL_BLOCKS = 2000;
const MAX_CONNECTIONS = 1000;

function countBlocks(blocks: Block[]): number {
  let total = 0;
  for (const block of blocks) {
    total += 1;
    const nested = nestedBlocks(block);
    if (nested) total += countBlocks(nested);
  }
  return total;
}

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

/** Trigger kinds the palette offers on the given platform (callback_data has no Discord counterpart). */
export function triggerSupportedOn(trigger: TriggerKind, platform: Platform): boolean {
  return platform === "telegram" || trigger !== "callback";
}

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
  // Callback triggers are Telegram-only; loading the flow on Discord drops them
  // (their blocks vanish with the card, like FSM blocks do).
  if (platform === "discord") {
    clone.commands = clone.commands.filter((c) => c.trigger !== "callback");
  }
  for (const c of clone.commands) c.blocks = keep(c.blocks);
  clone.init = clone.init.filter((b) => initBlockSupportedOn(b.type, platform));
  clone.standaloneBlocks = keep(clone.standaloneBlocks ?? []);
  return parseFlow(clone);
}

/** Normalizes a SQLite identifier (table/column): latin/digits/underscore, never starts with a digit. */
export function normalizeDbName(name: string): string {
  return normalizeVariableName(name).replace(/^(\d)/, "_$1");
}

/**
 * Canonical comparison form of a command name: trimmed, lowercased, leading slash(es)
 * stripped. Command names themselves are validated against this form in parseFlow.
 */
export function canonicalCommandName(name: string): string {
  return name.trim().toLowerCase().replace(/^\/+/, "");
}

/** Clamps a text field to `max` characters (trimmed first — trailing spaces are noise). */
function clampText(s: string, max: number): string {
  return s.trim().slice(0, max);
}

const MAX_MEDIA_VALUE = 2048;
const MAX_MEDIA_FILE_ID = 512;
const MAX_MEDIA_NAME = 200;
const ASSET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Normalizes a raw media attachment. Returns undefined when the value is not a
 * usable attachment: an unknown kind/source, or an empty source value. Only one
 * source value is kept (the one matching `source`); the others reset to "".
 */
export function normalizeMediaAttachment(raw: unknown): MediaAttachment | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  const kind = (MEDIA_KINDS as readonly string[]).includes(o["kind"] as string)
    ? (o["kind"] as MediaKind)
    : "photo";
  const source = (MEDIA_SOURCE_KINDS as readonly string[]).includes(o["source"] as string)
    ? (o["source"] as MediaSourceKind)
    : "url";
  const url = typeof o["url"] === "string" ? o["url"].trim().slice(0, MAX_MEDIA_VALUE) : "";
  const fileId =
    typeof o["fileId"] === "string" ? o["fileId"].trim().slice(0, MAX_MEDIA_FILE_ID) : "";
  const file = typeof o["file"] === "string" ? o["file"].trim().slice(0, MAX_MEDIA_VALUE) : "";
  const name = typeof o["name"] === "string" ? o["name"].trim().slice(0, MAX_MEDIA_NAME) : "";
  const value = source === "url" ? url : source === "file_id" ? fileId : file;
  if (value.length === 0) return undefined;
  if (source === "file" && !ASSET_ID_RE.test(file)) return undefined;
  return {
    kind,
    source,
    url: source === "url" ? url : "",
    fileId: source === "file_id" ? fileId : "",
    file: source === "file" ? file : "",
    name,
  };
}

function toInlineButtons(raw: unknown, labels: NewBlockLabels): InlineButton[] {
  if (!Array.isArray(raw)) return [{ label: labels.button(1), kind: "callback", value: "" }];
  const out: InlineButton[] = [];
  for (const b of raw) {
    if (typeof b === "string") {
      // Flows saved before typed buttons: "buttons" was a plain string[].
      const label = clampText(b, MAX_BUTTON_LABEL);
      if (label.length > 0) out.push({ label, kind: "callback", value: "" });
      continue;
    }
    const o = b as Record<string, unknown>;
    const label = clampText(typeof o["label"] === "string" ? o["label"] : "", MAX_BUTTON_LABEL);
    const kind = o["kind"] === "url" ? ("url" as const) : ("callback" as const);
    const value = (typeof o["value"] === "string" ? o["value"] : "").trim();
    if (label.length === 0) continue;
    if (kind === "url") {
      if (!URL_SCHEME_RE.test(value)) {
        log.warn("AnyConstructor: url button dropped (invalid url)", { value });
        continue;
      }
    } else if (value.length === 0) {
      // A callback button with no data can never be told apart at runtime.
      continue;
    }
    out.push({ label, kind, value });
  }
  return out.length > 0 ? out : [{ label: labels.button(1), kind: "callback", value: "" }];
}

function toKeyboardRows(raw: unknown, labels: NewBlockLabels): string[][] {
  if (!Array.isArray(raw) || raw.length === 0) return [[labels.button(1)]];
  const rows = raw
    .map((r) => (Array.isArray(r) ? r.filter((c): c is string => typeof c === "string") : []))
    .filter((r) => r.length > 0);
  return rows.length > 0 ? rows : [[labels.button(1)]];
}

/**
 * Poll/quiz options: blank entries dropped, each clamped to 100 chars, at most 10
 * (the Telegram limit), padded to the minimum. `kept` maps surviving old indices.
 */
function toPollOptions(
  raw: unknown,
  labels: NewBlockLabels,
): { options: string[]; kept: number[] } {
  const opts = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  const kept: number[] = [];
  const out: string[] = [];
  for (let i = 0; i < opts.length; i++) {
    const s = opts[i]!.trim();
    if (s.length === 0) continue;
    kept.push(i);
    out.push(s.slice(0, MAX_POLL_OPTION));
  }
  const options = out.slice(0, MAX_POLL_OPTIONS);
  while (options.length < MIN_POLL_OPTIONS) options.push(labels.option(options.length + 1));
  return { options, kept: kept.slice(0, MAX_POLL_OPTIONS) };
}

/** Select-menu options: 1–25 entries of ≤ 100 chars (the Discord limit). */
function toSelectOptions(raw: unknown, labels: NewBlockLabels): string[] {
  const opts = Array.isArray(raw) ? raw.filter((o): o is string => typeof o === "string") : [];
  const clamped = opts.map((o) => o.slice(0, MAX_POLL_OPTION)).slice(0, MAX_SELECT_OPTIONS);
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

/**
 * Canonical form of the menu entries as saved: trimmed, lowercased, leading slash
 * stripped, deduped. parseFlow later resolves them to command ids (name → id).
 */
function toMenuEntries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of raw) {
    if (typeof e !== "string") continue;
    const c = canonicalCommandName(e);
    if (c.length === 0 || seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

/** Normalizes a broadcast column: a SQLite identifier, capped (empty stays empty). */
export function normalizeBroadcastColumn(name: string): string {
  return normalizeDbName(name).slice(0, MAX_VARIABLE_NAME);
}

const SCHEDULE_KINDS: ReadonlySet<string> = new Set(["daily", "weekly", "interval"]);
const TIME_RE = /^(\d{2}):(\d{2})$/;

const clampInt = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));

/**
 * Normalizes a message-block schedule. Returns undefined for anything unusable:
 * an unknown kind, a missing/invalid "HH:MM" time. Values are clamped to sane
 * ranges (weekday 0–6 with 0 = Monday; interval 1–10080 minutes = a week).
 */
export function normalizeMessageSchedule(raw: unknown): MessageSchedule | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o["kind"] !== "string" || !SCHEDULE_KINDS.has(o["kind"])) return undefined;
  const timeRaw = typeof o["time"] === "string" ? o["time"] : "";
  const m = TIME_RE.exec(timeRaw);
  const time =
    m && Number(m[1]) <= 23 && Number(m[2]) <= 59
      ? timeRaw
      : o["kind"] === "interval"
        ? ""
        : "09:00";
  if (o["kind"] === "interval") {
    return { kind: "interval", everyMinutes: clampInt(Number(o["everyMinutes"]), 1, 10080) };
  }
  if (o["kind"] === "weekly") {
    return { kind: "weekly", weekday: clampInt(Number(o["weekday"]), 0, 6), time };
  }
  return { kind: "daily", time };
}

/**
 * Seconds until the next run of a daily/weekly schedule at/after `from` (local time).
 * Weekday uses the Python convention (Monday = 0); JS Date.getDay() is Sunday = 0,
 * so it is converted here. Returns null for interval schedules (they tick by period).
 */
export function secondsUntilSchedule(
  schedule: MessageSchedule,
  from: Date = new Date(),
): number | null {
  if (schedule.kind === "interval") return null;
  const m = TIME_RE.exec(schedule.time);
  if (!m) return null;
  const target = new Date(from);
  target.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (schedule.kind === "daily") {
    if (target.getTime() <= from.getTime()) target.setDate(target.getDate() + 1);
  } else {
    const pyWeekday = (from.getDay() + 6) % 7; // Monday = 0
    let add = (schedule.weekday - pyWeekday + 7) % 7;
    if (add === 0 && target.getTime() <= from.getTime()) add = 7;
    target.setDate(target.getDate() + add);
  }
  return Math.max(1, Math.round((target.getTime() - from.getTime()) / 1000));
}

/**
 * Container nesting cap. Input flows come from the client, so an extremely deep
 * chain of fsm_if/admin_if blocks must be rejected instead of overflowing the
 * stack while normalizing (or later walking) the tree.
 */
const MAX_BLOCK_DEPTH = 50;

/** Nested block lists keep command blocks only; stray init blocks are dropped. */
function normalizeBlockList(raw: unknown, labels: NewBlockLabels, depth = 0): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b) => normalizeBlock(b as Record<string, unknown>, labels, depth))
    .filter((b): b is Block => b !== null && !isInitBlock(b));
}

function normalizeBlock(
  raw: Record<string, unknown>,
  labels: NewBlockLabels,
  depth = 0,
): Block | InitBlock | null {
  if (depth > MAX_BLOCK_DEPTH) return null;
  const id = typeof raw["id"] === "string" ? raw["id"] : uid();
  switch (raw["type"]) {
    case "message": {
      const media = normalizeMediaAttachment(raw["media"]);
      const recipients = raw["recipients"] === "all" ? ("all" as const) : undefined;
      const schedule = normalizeMessageSchedule(raw["schedule"]);
      return {
        id,
        type: "message",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        ...(media ? { media } : {}),
        ...(recipients ? { recipients } : {}),
        ...(recipients
          ? {
              broadcastTable: normalizeDbName(
                typeof raw["broadcastTable"] === "string" ? raw["broadcastTable"] : "",
              ),
              broadcastColumn: normalizeBroadcastColumn(
                typeof raw["broadcastColumn"] === "string" ? raw["broadcastColumn"] : "",
              ),
            }
          : {}),
        ...(schedule ? { schedule } : {}),
      };
    }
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
        placeholder: clampText(
          typeof raw["placeholder"] === "string" ? raw["placeholder"] : "",
          MAX_SELECT_PLACEHOLDER,
        ),
        options: toSelectOptions(raw["options"], labels),
        variable: VAR_NAME_RE.test(typeof raw["variable"] === "string" ? raw["variable"] : "")
          ? (raw["variable"] as string)
          : "",
      };
    case "poll":
      return {
        id,
        type: "poll",
        question: clampText(
          typeof raw["question"] === "string" ? raw["question"] : "",
          MAX_POLL_QUESTION,
        ),
        options: toPollOptions(raw["options"], labels).options,
      };
    case "quiz": {
      const { options, kept } = toPollOptions(raw["options"], labels);
      // Reindex the correct answer over the surviving options BEFORE clamping it,
      // so dropped options do not silently move the answer to another option.
      const rawCorrect = Number(raw["correct"]);
      const reindexed = kept.indexOf(rawCorrect);
      return {
        id,
        type: "quiz",
        question: clampText(
          typeof raw["question"] === "string" ? raw["question"] : "",
          MAX_POLL_QUESTION,
        ),
        options,
        correct: clampQuizCorrect(reindexed >= 0 ? reindexed : rawCorrect, options.length),
        explanation: clampText(
          typeof raw["explanation"] === "string" ? raw["explanation"] : "",
          MAX_QUIZ_EXPLANATION,
        ),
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
    case "edit_message": {
      const media = normalizeMediaAttachment(raw["media"]);
      return {
        id,
        type: "edit_message",
        text: typeof raw["text"] === "string" ? raw["text"] : "",
        ...(media ? { media } : {}),
      };
    }
    case "http_request": {
      const presetRaw = raw["preset"];
      const preset =
        typeof presetRaw === "string" &&
        (HTTP_PRESET_KINDS as readonly string[]).includes(presetRaw)
          ? (presetRaw as HttpPresetKind)
          : undefined;
      // Manual header pairs: empty pairs dropped, names/values capped (no newlines).
      const toHeaders = (rawHeaders: unknown): HttpHeader[] | undefined => {
        if (!Array.isArray(rawHeaders)) return undefined;
        const out: HttpHeader[] = [];
        for (const h of rawHeaders.slice(0, 20)) {
          const o = (h ?? {}) as Record<string, unknown>;
          const name =
            typeof o["name"] === "string"
              ? o["name"]
                  .trim()
                  .replace(/[\r\n]/g, "")
                  .slice(0, 100)
              : "";
          const value =
            typeof o["value"] === "string" ? o["value"].replace(/[\r\n]/g, "").slice(0, 2000) : "";
          out.push({ name, value });
        }
        return out.length > 0 ? out : undefined;
      };
      // Preset fields: only the known keys of the chosen preset, capped.
      const toPresetFields = (
        rawFields: unknown,
        kind: HttpPresetKind,
      ): Record<string, string> | undefined => {
        if (typeof rawFields !== "object" || rawFields === null || Array.isArray(rawFields)) {
          return undefined;
        }
        const o = rawFields as Record<string, unknown>;
        const out: Record<string, string> = {};
        for (const def of HTTP_PRESET_FIELDS[kind]) {
          const v = o[def.key];
          if (typeof v === "string") out[def.key] = v.slice(0, 4000);
        }
        return Object.keys(out).length > 0 ? out : undefined;
      };
      const headers = toHeaders(raw["headers"]);
      const presetFields = preset ? toPresetFields(raw["presetFields"], preset) : undefined;
      const block: HttpRequestBlock = {
        id,
        type: "http_request",
        method: raw["method"] === "POST" ? "POST" : "GET",
        url: typeof raw["url"] === "string" ? raw["url"] : "",
        body: typeof raw["body"] === "string" ? raw["body"] : "",
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
        ...(headers ? { headers } : {}),
        ...(preset ? { preset } : {}),
        ...(presetFields ? { presetFields } : {}),
      };
      return block;
    }
    case "goto":
      return {
        id,
        type: "goto",
        command: canonicalCommandName(typeof raw["command"] === "string" ? raw["command"] : ""),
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
        blocks: normalizeBlockList(raw["blocks"], labels, depth + 1),
      };
    case "fsm_listen":
      return {
        id,
        type: "fsm_listen",
        step: normalizeStepName(typeof raw["step"] === "string" ? raw["step"] : ""),
        variable: normalizeVariableName(typeof raw["variable"] === "string" ? raw["variable"] : ""),
        blocks: normalizeBlockList(raw["blocks"], labels, depth + 1),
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
        // Old flows saved before permissions: the engine treats them as "settings".
        permission:
          typeof raw["permission"] === "string" && ADMIN_PERMISSION_SET.has(raw["permission"])
            ? (raw["permission"] as AdminPermission)
            : "settings",
        blocks: normalizeBlockList(raw["blocks"], labels, depth + 1),
      };
    case "commands_menu":
      return {
        id,
        type: "commands_menu",
        all: raw["all"] === true,
        commands: toMenuEntries(raw["commands"]),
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

/**
 * A grid cell, clamped to the canvas. Fractional cells are kept (rounded to a thousandth of
 * a cell, which is well under one pixel) because dropped blocks stay exactly where the
 * pointer released them instead of snapping to the lattice.
 */
function toCell(raw: unknown): Cell | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const c = o["c"];
  const r = o["r"];
  if (typeof c !== "number" || typeof r !== "number") return null;
  if (!Number.isFinite(c) || !Number.isFinite(r)) return null;
  return clampPlaneCell({ c, r });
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

/**
 * Gives every item a cell: saved ones are kept where the user dropped them, missing ones
 * fill in reading order. `exact` keeps a saved cell as saved (free placement may leave
 * blocks overlapping); without it a saved cell that really covers another card slides
 * clear of it, so cards never sit exactly on top of each other.
 */
function placeList<T extends { id: string }>(
  items: T[],
  layout: Layout,
  sizeOf: (x: T) => Footprint,
  taken: PlacedItem[],
  pxOf: (x: T) => { w: number; h: number },
  exact = false,
  plane = false,
): void {
  for (const it of items) {
    const size = sizeOf(it);
    const px = pxOf(it);
    const saved = layout[it.id];
    const pos = !saved
      ? firstFreeCell(taken, size)
      : exact
        ? plane
          ? clampPlaneCell(saved)
          : clampCell(saved)
        : findDropCell(taken, saved, size, undefined, px);
    layout[it.id] = pos;
    taken.push({ id: it.id, pos, size, px });
  }
}

function placeBlocks(blocks: Block[], layout: Layout): void {
  // Container-block children are not placed on the cell lattice — they are
  // auto-stacked vertically, so only top-level blocks get cells.
  placeList(
    blocks,
    layout,
    (x) => blockFootprint(x, layout),
    [],
    (x) => blockPixelSize(x, layout),
    true,
  );
}

/** Assigns cells to unplaced items, resolves collisions, drops stale ids and sorts by cell. */
function normalizeLayout(f: Flow): void {
  const standalone = f.standaloneBlocks ?? [];
  const known = new Set<string>([INIT_SECTION_ID]);
  // Nested children are excluded on purpose: their layout entries are stale and get dropped.
  for (const c of f.commands) known.add(c.id);
  for (const b of f.init) known.add(b.id);
  for (const c of f.commands) for (const b of c.blocks) known.add(b.id);
  // Standalone blocks live on the plane and keep their own cell like commands do.
  for (const b of standalone) known.add(b.id);
  for (const id of Object.keys(f.layout)) if (!known.has(id)) delete f.layout[id];

  for (const c of f.commands) placeBlocks(c.blocks, f.layout);
  placeList(
    f.init,
    f.layout,
    () => ({ cw: 1, ch: 1 }),
    [],
    (x) => blockPixelSize(x, f.layout),
    true,
  );

  const initSize = initSectionFootprint(f.init, f.layout);
  const taken: PlacedItem[] = [
    {
      id: INIT_SECTION_ID,
      pos: f.initPos,
      size: initSize,
      px: initSectionPixelSize(f.init, f.layout),
    },
  ];
  placeList(
    f.commands,
    f.layout,
    (c) => commandFootprint(c, f.layout),
    taken,
    (c) => commandPixelSize(c, f.layout),
  );
  placeList(
    standalone,
    f.layout,
    (b) => blockFootprint(b, f.layout),
    taken,
    (b) => blockPixelSize(b, f.layout),
    true,
    true,
  );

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
  if (f && Array.isArray(f.init) && f.init.length > MAX_INIT_BLOCKS) {
    throw appError("flowTooLarge");
  }
  if (f && Array.isArray(f.commands) && f.commands.length > MAX_COMMANDS) {
    throw appError("flowTooLarge");
  }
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
          // Legacy «Оплата Stars» triggers no longer exist; their blocks are kept as a
          // message handler instead of silently disappearing with the card.
          const trigger: TriggerKind =
            c.trigger === "message" || c.trigger === "callback"
              ? c.trigger
              : c.trigger === "payment"
                ? "message"
                : "command";
          const rawName = typeof c.name === "string" ? c.name : "";
          let name: string;
          if (trigger === "command") {
            // Telegram: ^[a-z0-9_]{1,32}$; Discord allows the same set plus "-".
            // Rejecting here keeps set_my_commands / tree.sync() 4xx away from bot start.
            name = canonicalCommandName(rawName);
            if (!/^[a-z0-9_]{1,32}$/.test(name)) throw appError("invalidCommandName");
          } else {
            // Message/callback triggers are free-form text; line breaks would break the
            // generated F.text == / F.data == comparisons, so collapse them to one space.
            // The editor caps these names at MAX_TRIGGER_TEXT; enforce the same cap here.
            name = clampText(rawName.replace(/[\r\n]+/g, " "), MAX_TRIGGER_TEXT);
          }
          return {
            id: typeof c.id === "string" ? c.id : uid(),
            trigger,
            name,
            description: typeof c.description === "string" ? c.description : "",
            blocks,
          };
        })
      : [];
  // commands_menu entries are stored as command ids: resolve any saved name to the
  // command's id so the menu survives renames. Unresolvable entries are kept and
  // skipped loudly by codegen (the user may still be mid-edit).
  const menuCommands = commands.filter((c) => c.trigger === "command");
  const byId = new Map(menuCommands.map((c) => [c.id, c]));
  const byName = new Map(menuCommands.map((c) => [c.name, c]));
  for (const b of init) {
    if (b.type !== "commands_menu") continue;
    const resolved: string[] = [];
    const seen = new Set<string>();
    for (const entry of b.commands) {
      const hit = byId.has(entry) ? entry : (byName.get(entry)?.id ?? entry);
      if (seen.has(hit)) continue;
      seen.add(hit);
      resolved.push(hit);
    }
    b.commands = resolved;
  }
  const rawFlow = (f ?? {}) as Record<string, unknown>;
  const standaloneBlocks: Block[] = [];
  if (
    Array.isArray(rawFlow["standaloneBlocks"]) &&
    (rawFlow["standaloneBlocks"] as unknown[]).length > MAX_STANDALONE_BLOCKS
  ) {
    throw appError("flowTooLarge");
  }
  if (Array.isArray(rawFlow["standaloneBlocks"])) {
    for (const b of rawFlow["standaloneBlocks"] as unknown[]) {
      const n = normalizeBlock(b as Record<string, unknown>, labels);
      if (n && !isInitBlock(n)) standaloneBlocks.push(n);
    }
  }

  if (init.length > MAX_INIT_BLOCKS || standaloneBlocks.length > MAX_STANDALONE_BLOCKS) {
    throw appError("flowTooLarge");
  }
  const totalBlocks =
    init.length +
    standaloneBlocks.reduce((n, block) => n + countBlocks([block]), 0) +
    commands.reduce((n, command) => n + countBlocks(command.blocks), 0);
  if (totalBlocks > MAX_TOTAL_BLOCKS) throw appError("flowTooLarge");

  const validIds = new Set<string>();
  // Nested container children are connectable too, so their ids must survive a save/load.
  const addBlockIds = (blocks: Block[]): void => {
    for (const b of blocks) {
      validIds.add(b.id);
      const nested = nestedBlocks(b);
      if (nested) addBlockIds(nested);
    }
  };
  for (const c of commands) {
    validIds.add(c.id);
    addBlockIds(c.blocks);
  }
  for (const b of init) validIds.add(b.id);
  addBlockIds(standaloneBlocks);

  const connections: Connection[] = [];
  if (Array.isArray(rawFlow["connections"])) {
    for (const conn of rawFlow["connections"] as unknown[]) {
      if (!conn || typeof conn !== "object") continue;
      const cObj = conn as Record<string, unknown>;
      const fromId = cObj["fromId"];
      const toId = cObj["toId"];
      if (
        typeof fromId === "string" &&
        typeof toId === "string" &&
        validIds.has(fromId) &&
        validIds.has(toId)
      ) {
        const fromPort = cObj["fromPort"];
        const toPort = cObj["toPort"];
        connections.push({
          id: typeof cObj["id"] === "string" ? cObj["id"] : uid(),
          fromId,
          toId,
          fromPort: typeof fromPort === "string" ? fromPort : undefined,
          toPort: typeof toPort === "string" ? toPort : undefined,
        });
      }
    }
  }

  if (connections.length > MAX_CONNECTIONS) throw appError("flowTooLarge");

  const flow: Flow = {
    commands,
    init,
    layout: toLayout(f?.layout),
    initPos: toCell(f?.initPos) ?? { c: 0, r: 0 },
    standaloneBlocks,
    connections,
  };
  normalizeLayout(flow);
  return flow;
}

/**
 * Returns every block that runs for a command, in execution order. Command blocks keep
 * their grid order; connections add standalone blocks and may move a block before
 * another one (a strip into its input) or after it (a strip out of its output).
 *
 * The command card itself is the entry node: strips leaving it start the handler even
 * when the command has no blocks. Connections to another command's blocks are ignored,
 * because every command has its own handler.
 */
export function getCommandBlocks(cmd: CommandBlock, flow: Flow): Block[] {
  const connections = flow.connections ?? [];
  if (connections.length === 0) return cmd.blocks;

  // Only this handler's own blocks and the canvas' standalone blocks can run here.
  const executable = new Map<string, Block>();
  for (const b of cmd.blocks) executable.set(b.id, b);
  for (const b of flow.standaloneBlocks ?? []) executable.set(b.id, b);

  const related = connections.filter(
    (c) =>
      (c.fromId === cmd.id || executable.has(c.fromId)) &&
      (c.toId === cmd.id || executable.has(c.toId)),
  );

  // Walk the connection graph in both directions from the command and its blocks: a
  // standalone block linked into a command block must run before it, one linked out of
  // it after it. Unrelated standalone blocks stay unwired.
  const adjacency = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = adjacency.get(a) ?? [];
    list.push(b);
    adjacency.set(a, list);
  };
  for (const c of related) {
    link(c.fromId, c.toId);
    link(c.toId, c.fromId);
  }
  const reachable = new Set<string>();
  const queue: string[] = [cmd.id, ...cmd.blocks.map((b) => b.id)];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const next of adjacency.get(id) ?? []) {
      if (!reachable.has(next)) queue.push(next);
    }
  }

  const candidates = [...cmd.blocks, ...(flow.standaloneBlocks ?? [])].filter((b) =>
    reachable.has(b.id),
  );
  if (candidates.length === cmd.blocks.length && related.length === 0) return cmd.blocks;

  // Keep the grid order as the baseline, then let strips impose their direction. A
  // stable topological sort makes a strip into a block move its source before it, and
  // one out of a block move its target after it.
  const baseIndex = new Map<string, number>();
  candidates.forEach((b, i) => baseIndex.set(b.id, i));
  const indegree = new Map<string, number>(candidates.map((b) => [b.id, 0]));
  const outgoing = new Map<string, Set<string>>();
  for (const c of related) {
    if (!executable.has(c.fromId) || !executable.has(c.toId)) continue;
    if (!reachable.has(c.fromId) || !reachable.has(c.toId) || c.fromId === c.toId) continue;
    const targets = outgoing.get(c.fromId) ?? new Set<string>();
    if (targets.has(c.toId)) continue;
    targets.add(c.toId);
    outgoing.set(c.fromId, targets);
    indegree.set(c.toId, (indegree.get(c.toId) ?? 0) + 1);
  }

  const byBase = (a: string, b: string) => (baseIndex.get(a) ?? 0) - (baseIndex.get(b) ?? 0);
  const ready = candidates.map((b) => b.id).filter((id) => indegree.get(id) === 0);
  ready.sort(byBase);
  const ordered: Block[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    const b = executable.get(id);
    if (b) ordered.push(b);
    for (const next of outgoing.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) {
        ready.push(next);
        ready.sort(byBase);
      }
    }
  }
  // Cyclic strips have no first block; fall back to the on-canvas order for them.
  for (const b of candidates) {
    if (!ordered.some((x) => x.id === b.id)) ordered.push(b);
  }
  return ordered;
}
