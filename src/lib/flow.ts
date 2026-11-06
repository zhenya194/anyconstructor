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
export type DelayBlock = { id: string; type: "delay"; seconds: number };
export type Block =
  MessageBlock | ButtonsBlock | PollBlock | DelayBlock | ReplyKeyboardBlock | RemoveKeyboardBlock;
export type BlockType = Block["type"];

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
export type Flow = { commands: CommandBlock[] };

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Telegram accepts 2–10 poll answer options. */
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;

/** Reasonable UI caps for reply keyboard rows (Telegram itself is more permissive). */
export const MAX_KB_ROWS = 10;
export const MAX_KB_ROW_BUTTONS = 8;

/** Max length of the message text a "message" trigger matches. */
export const MAX_TRIGGER_TEXT = 256;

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

function normalizeBlock(raw: Record<string, unknown>): Block | null {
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
    case "delay":
      return { id, type: "delay", seconds: clampDelay(Number(raw["seconds"])) };
    // Removed kinds (media, image, location, contact, chat_action) and unknowns are dropped.
    default:
      return null;
  }
}

export function parseFlow(raw: unknown): Flow {
  const f = raw as {
    commands?: {
      id?: string;
      trigger?: string;
      name?: string;
      description?: string;
      blocks?: unknown[];
    }[];
  } | null;
  if (!f || !Array.isArray(f.commands)) return { commands: [] };
  return {
    commands: f.commands.map((c) => ({
      id: typeof c.id === "string" ? c.id : uid(),
      trigger: c.trigger === "message" ? ("message" as const) : ("command" as const),
      name: typeof c.name === "string" ? c.name.trim() : "",
      description: typeof c.description === "string" ? c.description : "",
      blocks: Array.isArray(c.blocks)
        ? c.blocks
            .map((b) => normalizeBlock(b as Record<string, unknown>))
            .filter((b): b is Block => b !== null)
        : [],
    })),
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
