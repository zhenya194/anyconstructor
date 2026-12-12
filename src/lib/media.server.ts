// Server-only store for media files uploaded from the «Сообщение» block.
//
// Metadata lives in the `bot_media` table (see the last migration in
// db.server.ts); the bytes live on disk under data/media/<botId>/<id><ext>.
// Flows reference an upload only by asset id (`media.file`), never inline —
// the 512 KB flow cap cannot hold a 200 MB video. Codegen turns a `file`
// source into a project-local `media/<file>` path and the files are copied
// into downloaded archives and hosted projects by `mediaAssetsForFlow`.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { appError } from "./errors";
import {
  MEDIA_KIND_EXTENSIONS,
  MEDIA_KINDS,
  MEDIA_KIND_MIME_PREFIX,
  MEDIA_UPLOAD_LIMITS,
  MAX_MEDIA_UPLOAD_BYTES,
} from "./flow/constants";
import type { Block, Flow, MediaKind as MediaKindType } from "./flow/types";
/** One uploaded media file as recorded in `bot_media`. */
export type BotMediaRecord = {
  id: string;
  botId: string;
  kind: MediaKindType;
  /** Original upload name, as shown in the editor hint. */
  name: string;
  mime: string;
  size: number;
  /** Lowercase extension including the dot ("" when unknown). */
  ext: string;
  createdAt: string;
};

type BotMediaRow = {
  id: string;
  bot_id: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
  ext: string;
  created_at: string;
};

const MEDIA_ROOT = process.env["ANYCONSTRUCTOR_MEDIA_PATH"]
  ? path.resolve(process.env["ANYCONSTRUCTOR_MEDIA_PATH"])
  : path.resolve(process.cwd(), "data", "media");

const ASSET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * True when an uploaded file may be served with `Content-Disposition: inline`.
 * Uploads carry a client-supplied MIME type, so anything active (HTML, SVG that
 * can run script) is downloaded instead of rendered in the app origin.
 */
export function isInlineMediaMime(mime: string): boolean {
  const clean = mime.toLowerCase().split(";")[0]!.trim();
  return /^(image|video|audio)\//.test(clean) && clean !== "image/svg+xml";
}

/** Project-relative path a generated bot loads an uploaded file from. */
export function mediaProjectPath(record: Pick<BotMediaRecord, "id" | "ext">): string {
  return `media/${record.id}${record.ext}`;
}

function botMediaDir(botId: string): string {
  return path.join(MEDIA_ROOT, botId);
}

function assetFilePath(record: Pick<BotMediaRecord, "botId" | "id" | "ext">): string {
  return path.join(botMediaDir(record.botId), `${record.id}${record.ext}`);
}

function toRecord(row: BotMediaRow): BotMediaRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    kind: (MEDIA_KINDS as readonly string[]).includes(row.kind)
      ? (row.kind as MediaKindType)
      : "document",
    name: row.name,
    mime: row.mime,
    size: row.size,
    ext: row.ext,
    createdAt: row.created_at,
  };
}

/** DB handle is injected lazily: db.server opens SQLite at import time. */
async function dbModule(): Promise<typeof import("./db.server")> {
  return import("./db.server");
}

/**
 * Validates an upload against the per-kind caps (photo 1 MB, video 200 MB, …)
 * and the expected MIME prefix / extension. Throws coded errors the client
 * localizes (`mediaTooLarge`, `mediaTypeMismatch`, `mediaEmpty`).
 */
export function assertMediaUpload(
  kind: MediaKindType,
  bytes: Uint8Array,
  mime: string,
  name: string,
): void {
  // The kind arrives from the request: an unknown value would silently skip the
  // per-kind caps and MIME checks below, so it is rejected instead.
  if (!(MEDIA_KINDS as readonly string[]).includes(kind)) throw appError("mediaTypeMismatch");
  if (bytes.length === 0) throw appError("mediaEmpty");
  const limit = MEDIA_UPLOAD_LIMITS[kind] ?? MAX_MEDIA_UPLOAD_BYTES;
  if (bytes.length > limit) throw appError("mediaTooLarge", bytes.length, limit);
  const cleanMime = mime.toLowerCase().split(";")[0]!.trim();
  const prefix = MEDIA_KIND_MIME_PREFIX[kind] ?? "";
  if (prefix && cleanMime && !cleanMime.startsWith(prefix)) {
    throw appError("mediaTypeMismatch");
  }
  const exts = MEDIA_KIND_EXTENSIONS[kind] ?? [];
  if (exts.length > 0) {
    const dot = name.lastIndexOf(".");
    const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
    const mimeOk = prefix !== "" && cleanMime.startsWith(prefix);
    if (!mimeOk && ext !== "" && !exts.includes(ext)) {
      throw appError("mediaTypeMismatch");
    }
    if (!mimeOk && ext === "") throw appError("mediaTypeMismatch");
  }
}

function extOf(name: string, mime: string): string {
  const dot = name.lastIndexOf(".");
  if (dot >= 0 && dot < name.length - 1) {
    const ext = name.slice(dot).toLowerCase();
    return /^[.][a-z0-9]{1,10}$/.test(ext) ? ext : "";
  }
  const byMime: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
  };
  return byMime[mime.toLowerCase().split(";")[0]!.trim()] ?? "";
}

/** Stores one uploaded file for a bot and returns its metadata row. */
export async function storeBotMedia(
  botId: string,
  kind: MediaKindType,
  bytes: Uint8Array,
  mime: string,
  name: string,
): Promise<BotMediaRecord> {
  assertMediaUpload(kind, bytes, mime, name);
  const id = randomUUID();
  const cleanName = path.basename(name).slice(0, 200);
  const ext = extOf(cleanName, mime);
  const record: BotMediaRecord = {
    id,
    botId,
    kind,
    name: cleanName,
    mime: mime.toLowerCase().split(";")[0]!.trim(),
    size: bytes.length,
    ext,
    createdAt: new Date().toISOString(),
  };
  mkdirSync(botMediaDir(botId), { recursive: true });
  writeFileSync(assetFilePath(record), bytes);
  const db = await dbModule();
  db.insertBotMedia(record);
  return record;
}

/** Metadata for one asset of a bot; null when it is not that bot's file. */
export async function getBotMedia(botId: string, assetId: string): Promise<BotMediaRecord | null> {
  if (!ASSET_ID_RE.test(assetId)) return null;
  const db = await dbModule();
  const row = db.getBotMediaRow(botId, assetId);
  return row ? toRecord(row) : null;
}

/** All uploads of a bot, oldest first. */
export async function listBotMedia(botId: string): Promise<BotMediaRecord[]> {
  const db = await dbModule();
  return db.listBotMediaRows(botId).map(toRecord);
}

/** Deletes one upload (row + bytes). Returns false when it did not exist. */
export async function deleteBotMedia(botId: string, assetId: string): Promise<boolean> {
  if (!ASSET_ID_RE.test(assetId)) return false;
  const record = await getBotMedia(botId, assetId);
  if (!record) return false;
  try {
    rmSync(assetFilePath(record), { force: true });
  } catch {
    // A leftover file is harmless; the row is the source of truth.
  }
  const db = await dbModule();
  db.deleteBotMediaRow(botId, assetId);
  return true;
}

/** Raw bytes of an upload, or null when the row/file is gone. */
export function readBotMediaBytes(
  record: Pick<BotMediaRecord, "botId" | "id" | "ext">,
): Uint8Array | null {
  const file = assetFilePath(record);
  if (!existsSync(file)) return null;
  return readFileSync(file);
}

/** Size in bytes of an upload on disk (0 when missing). */
export function botMediaFileSize(record: Pick<BotMediaRecord, "botId" | "id" | "ext">): number {
  try {
    return statSync(assetFilePath(record)).size;
  } catch {
    return 0;
  }
}

/**
 * Resolves every `source: "file"` attachment of a flow to its project file.
 * Returns a map from project-relative path (`media/<id><ext>`) to bytes, plus
 * the list of referenced asset ids that no longer exist (the editor ignores
 * them; codegen falls back to a comment). Used by downloads and hosting.
 */
export async function mediaAssetsForFlow(
  botId: string,
  flow: Flow,
): Promise<{ files: Record<string, Uint8Array>; missing: string[] }> {
  const ids = new Set<string>();
  const visit = (blocks: readonly Block[]): void => {
    for (const b of blocks) {
      if (
        (b.type === "message" || b.type === "edit_message") &&
        b.media?.source === "file" &&
        b.media.file
      ) {
        ids.add(b.media.file);
      }
      if (b.type === "admin_if" || b.type === "fsm_if" || b.type === "fsm_listen") {
        visit(b.blocks);
      }
    }
  };
  for (const cmd of flow.commands) visit(cmd.blocks);
  if (flow.standaloneBlocks) visit(flow.standaloneBlocks);

  const files: Record<string, Uint8Array> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const record = await getBotMedia(botId, id);
    const bytes = record ? readBotMediaBytes(record) : null;
    if (!record || !bytes) {
      missing.push(id);
      continue;
    }
    files[mediaProjectPath(record)] = bytes;
  }
  return { files, missing };
}

/** Removes a bot's whole media directory (bot deletion cleanup). */
export function removeBotMediaDir(botId: string): void {
  try {
    rmSync(botMediaDir(botId), { recursive: true, force: true });
  } catch {
    // Best effort: orphaned bytes next to a deleted bot are inert.
  }
}
