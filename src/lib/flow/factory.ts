import type { Block, BlockType, InitBlock, InitBlockType } from "./types";
import {
  MAX_POLL_OPTIONS,
  MAX_STARS_AMOUNT,
  MIN_POLL_OPTIONS,
  MIN_STARS_AMOUNT,
  MAX_STARS_PAYLOAD,
  REACTION_EMOJIS,
  STARS_CHARGE_VAR,
  STARS_PAYER_VAR,
} from "./constants";

export const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Labels for the placeholder content of new blocks. The editor passes the
 * user's locale; everything else (tests, fixtures) falls back to Russian.
 */
export type NewBlockLabels = {
  button: (n: number) => string;
  option: (n: number) => string;
};

export const DEFAULT_NEW_BLOCK_LABELS: NewBlockLabels = {
  button: (n) => `Кнопка ${n}`,
  option: (n) => `Вариант ${n}`,
};

export function newBlock(
  type: BlockType,
  labels: NewBlockLabels = DEFAULT_NEW_BLOCK_LABELS,
): Block {
  const id = uid();
  switch (type) {
    case "message":
      return { id, type, text: "" };
    case "buttons":
      return {
        id,
        type,
        text: "",
        buttons: [{ label: labels.button(1), kind: "callback", value: "" }],
      };
    case "poll":
      return { id, type, question: "", options: [labels.option(1), labels.option(2)] };
    case "quiz":
      return {
        id,
        type,
        question: "",
        options: [labels.option(1), labels.option(2)],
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
    case "stars_invoice":
      return { id, type, title: "", description: "", payload: "", amount: 1 };
    case "stars_refund":
      return { id, type, chargeVariable: STARS_CHARGE_VAR, payerVariable: STARS_PAYER_VAR };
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
        rows: [[labels.button(1)]],
        resize: true,
        oneTime: false,
        placeholder: "",
      };
    case "remove_keyboard":
      return { id, type, text: "" };
    case "select_menu":
      return {
        id,
        type,
        text: "",
        placeholder: "",
        options: [labels.option(1), labels.option(2)],
        variable: "",
      };
    case "admin_if":
      return { id, type, permission: "settings", blocks: [] };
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

/** Clamps a Stars price to a positive integer within the UI cap. */
export function clampStarsAmount(n: number): number {
  const v = Math.round(Number.isFinite(n) ? n : MIN_STARS_AMOUNT);
  return Math.min(MAX_STARS_AMOUNT, Math.max(MIN_STARS_AMOUNT, v));
}

/** UTF-8 byte length of a Stars invoice payload (Telegram's limit is bytes, not characters). */
export function starsPayloadBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Trims a Stars invoice payload to Telegram's 128-byte limit without splitting a character. */
export function clampStarsPayload(text: string): string {
  const trimmed = text.trim();
  if (starsPayloadBytes(trimmed) <= MAX_STARS_PAYLOAD) return trimmed;
  let out = "";
  for (const ch of trimmed) {
    if (starsPayloadBytes(out + ch) > MAX_STARS_PAYLOAD) break;
    out += ch;
  }
  return out;
}

/** Clamps poll option count to the Telegram limit. */
export function clampPollOptionCount(n: number): number {
  return Math.min(MAX_POLL_OPTIONS, Math.max(MIN_POLL_OPTIONS, n));
}
