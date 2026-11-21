import type { AdminPermission, DbColumnType } from "./types";

/** Capability toggles of the admin block (labels live in t.editor.adminPermissions). */
export const ADMIN_PERMISSION_KEYS = [
  "broadcast",
  "manage_users",
  "moderation",
  "stats",
  "settings",
  "content",
] as const satisfies readonly AdminPermission[];

export const DB_COLUMN_TYPES: readonly DbColumnType[] = ["text", "integer", "real"];

/** Leaf block tile size in plane px. */
export const TILE_W = 320;
export const TILE_H = 380;
/** Gap between tiles; the lattice pitch is the tile plus the gap. */
export const TILE_GAP = 16;
export const CELL_W = TILE_W + TILE_GAP;
export const CELL_H = TILE_H + TILE_GAP;

/** Card chrome around a container's inner grid. */
export const CARD_PAD = 24;
/**
 * Vertical gap between a parent node card and the grid of its children.
 * Connector lines are drawn inside it, so children read as linked nodes
 * instead of being boxed into the parent.
 */
export const NODE_GAP = 28;
export const CARD_HEADER_H = 120;
export const CARD_FOOTER_H = 64;
export const INIT_HEADER_H = 96;
export const ADMIN_IF_HEADER_H = 56;
export const ADMIN_IF_FOOTER_H = 64;
/** Fixed settings rows inside a container node card (keeps the tile height predictable). */
export const ADMIN_IF_SETTINGS_H = 48;
export const FSM_IF_SETTINGS_H = 56;
export const FSM_LISTEN_SETTINGS_H = 120;

/** Telegram accepts 2–10 poll answer options. */
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;

/** Reasonable UI caps for reply keyboard rows (Telegram itself is more permissive). */
export const MAX_KB_ROWS = 10;
export const MAX_KB_ROW_BUTTONS = 8;

/** Discord select menu accepts 1–25 options. */
export const MIN_SELECT_OPTIONS = 1;
export const MAX_SELECT_OPTIONS = 25;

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
