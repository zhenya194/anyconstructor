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

/**
 * Finite canvas bounds in cells. The plane extends on both sides of the origin, so blocks
 * can be placed left/up of (0, 0) too, while the canvas stays bounded.
 */
export const CANVAS_MIN_CELL = -1024;
export const CANVAS_MAX_CELL = 1024;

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

/** Chat kinds a media attachment can be sent as (see MediaKind). */
export const MEDIA_KINDS = ["photo", "video", "animation", "document", "audio", "sticker"] as const;

/** How a media attachment is sourced (see MediaSourceKind). */
export const MEDIA_SOURCE_KINDS = ["url", "file_id", "file"] as const;

/** Telegram Bot API: local-server uploads accept up to 2 GB; the builder caps uploads far below that. */
export const MAX_MEDIA_UPLOAD_BYTES = 200 * 1024 * 1024;

/**
 * Per-kind upload caps enforced by the builder (the user's product limits):
 * photos 1 MB, videos 200 MB; the remaining kinds share the Telegram friendly
 * limits so a file the builder accepts also passes the Bot API.
 */
export const MEDIA_UPLOAD_LIMITS: Record<string, number> = {
  photo: 1 * 1024 * 1024,
  video: MAX_MEDIA_UPLOAD_BYTES,
  animation: 16 * 1024 * 1024,
  document: MAX_MEDIA_UPLOAD_BYTES,
  audio: 20 * 1024 * 1024,
  sticker: 512 * 1024,
};

/** MIME prefix expected for each media kind when a user uploads a file. */
export const MEDIA_KIND_MIME_PREFIX: Record<string, string> = {
  photo: "image/",
  video: "video/",
  animation: "video/",
  document: "",
  audio: "audio/",
  sticker: "image/",
};

/** File extensions accepted per media kind (fallback when the browser reports a generic MIME type). */
export const MEDIA_KIND_EXTENSIONS: Record<string, string[]> = {
  photo: ["jpg", "jpeg", "png", "gif", "webp", "bmp", "tiff"],
  video: ["mp4", "mov", "mkv", "webm", "avi"],
  animation: ["gif", "mp4"],
  document: [],
  audio: ["mp3", "ogg", "oga", "wav", "flac", "m4a"],
  sticker: ["png", "webp"],
};
