export type MessageBlock = { id: string; type: "message"; text: string };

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
  | HttpRequestBlock
  | GotoBlock
  | AdminIfBlock;
export type BlockType = Block["type"];

/** Bot-level blocks that live outside commands (the «Инициализация» section). */
export type InitBlock = AdminBlock | CommandsMenuBlock;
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
export type Flow = { commands: CommandBlock[]; init: InitBlock[] };

export const uid = () => Math.random().toString(36).slice(2, 10);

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

/** Telegram/Discord user ids are numeric (Discord snowflakes reach 20 digits). */
export const MAX_USER_ID = 20;

/** Reasonable cap on admins registered by one admin block. */
export const MAX_ADMINS = 10;

const ADMIN_PERMISSION_SET: ReadonlySet<string> = new Set(ADMIN_PERMISSIONS.map((p) => p.key));

const INIT_BLOCK_TYPES: ReadonlySet<string> = new Set<InitBlockType>(["admin", "commands_menu"]);

/** True for bot-level init blocks (the «Инициализация» section), false for command blocks. */
export function isInitBlock(b: Block | InitBlock): b is InitBlock {
  return INIT_BLOCK_TYPES.has(b.type);
}

/** True when a palette/drop payload names an init block type. */
export function isInitBlockType(t: string): t is InitBlockType {
  return INIT_BLOCK_TYPES.has(t);
}

/** Finds a block by id, descending into nested «Если админ» lists. */
export function findBlockDeep(blocks: Block[], id: string): Block | undefined {
  for (const b of blocks) {
    if (b.id === id) return b;
    if (b.type === "admin_if") {
      const found = findBlockDeep(b.blocks, id);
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
    if (b.type === "admin_if") {
      const found = extractBlockDeep(b.blocks, id);
      if (found) return found;
    }
  }
  return null;
}

/** True when `id` is `b` itself or sits inside its nested blocks (guards against move cycles). */
export function blockContainsId(b: Block, id: string): boolean {
  if (b.id === id) return true;
  return b.type === "admin_if" && b.blocks.some((x) => blockContainsId(x, id));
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
    // Removed kinds (media, image, location, contact, chat_action) and unknowns are dropped.
    default:
      return null;
  }
}

export function parseFlow(raw: unknown): Flow {
  const f = raw as {
    init?: unknown;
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
  if (!f || !Array.isArray(f.commands)) return { commands: [], init };
  return {
    commands: f.commands.map((c) => {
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
    }),
    init,
  };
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
    case "http_request":
      return { id, type, method: "GET", url: "", body: "", variable: "" };
    case "goto":
      return { id, type, command: "" };
    case "delay":
      return { id, type, seconds: 1 };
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
  }
}

/** Normalizes a command name: lowercase latin/digits/underscore, max 32 chars, no leading slash. */
export function normalizeCommand(name: string): string {
  return name
    .replace(/^\/+/, "")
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

/** Swaps two items of an array in place (no-op when an index is out of range). */
export function swap<T>(arr: T[], i: number, j: number) {
  const a = arr[i],
    b = arr[j];
  if (a === undefined || b === undefined) return;
  arr[i] = b;
  arr[j] = a;
}
