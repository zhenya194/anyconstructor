// Server-only SQLite layer (node:sqlite). Reach it via dynamic import inside
// server-fn handlers — a top-level import would drag Node APIs into the client.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { deleteCookie, getCookie, getRequestIP, setCookie } from "@tanstack/react-start/server";

import { nextRateDecision, type RateLimitRule, type RateState } from "./auth-rate";
import type { SessionUser } from "./auth";
import type { Bot } from "./bots";

const DB_PATH = path.resolve(process.cwd(), "data", "app.db");
mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

// Ordered migrations applied once and recorded in schema_migrations.
// Fresh DBs run every entry; existing pre-versioning DBs are stamped at 0 first
// (the initial statements are CREATE IF NOT EXISTS, so re-running them is safe).
const MIGRATIONS: string[] = [
  `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bots (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'telegram',
    username TEXT,
    flow TEXT NOT NULL DEFAULT '{"commands":[]}',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS auth_rate_limits (
    bucket TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    window_start INTEGER NOT NULL
  );
  `,
  `
  ALTER TABLE users ADD COLUMN locale TEXT;
  `,
  `
  CREATE TABLE IF NOT EXISTS mails (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'general',
    meta TEXT,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  `,
];

function migrate(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const row = database.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as {
    v: number | null;
  };
  const applied = row.v ?? 0;
  for (let version = applied + 1; version <= MIGRATIONS.length; version++) {
    const sql = MIGRATIONS[version - 1];
    if (!sql) throw new Error(`Missing migration ${version}`);
    database.exec(sql);
    database
      .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
      .run(version, new Date().toISOString());
  }
}

migrate(db);

const SESSION_COOKIE = "session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const SESSION_TTL_MS = SESSION_MAX_AGE * 1000;

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  locale: string | null;
  created_at: string;
};

type BotRow = {
  id: string;
  user_id: string;
  name: string;
  platform: string;
  username: string | null;
  flow: string;
  is_active: number;
  created_at: string;
};

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(hash, "hex"));
}

export function findUserByEmail(email: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined;
}

export function createUser(
  email: string,
  password: string,
  displayName: string | null,
  locale: string | null = null,
): SessionUser {
  const id = randomUUID();
  db.prepare(
    "INSERT INTO users (id, email, password_hash, display_name, locale, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, email, hashPassword(password), displayName, locale, new Date().toISOString());
  return { id, email, display_name: displayName, locale };
}

export function updateUserPassword(userId: string, password: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), userId);
}

export function updateUserName(userId: string, displayName: string | null): void {
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(displayName, userId);
}

export function updateUserLocale(userId: string, locale: string | null): void {
  db.prepare("UPDATE users SET locale = ? WHERE id = ?").run(locale, userId);
}

export function getUserLocale(userId: string): string | null {
  const row = db.prepare("SELECT locale FROM users WHERE id = ?").get(userId) as
    { locale: string | null } | undefined;
  return row?.locale ?? null;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date(now).toISOString());
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  ).run(
    hashToken(token),
    userId,
    new Date(now + SESSION_TTL_MS).toISOString(),
    new Date(now).toISOString(),
  );
  return token;
}

function userByToken(token: string): SessionUser | null {
  const row = db
    .prepare(
      "SELECT u.id, u.email, u.display_name, u.locale FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .get(hashToken(token), new Date().toISOString()) as SessionUser | undefined;
  return row ?? null;
}

export function currentSessionUser(): SessionUser | null {
  const token = getCookie(SESSION_COOKIE);
  return token ? userByToken(token) : null;
}

export function setSessionCookie(token: string): void {
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function destroyCurrentSession(): void {
  const token = getCookie(SESSION_COOKIE);
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  deleteCookie(SESSION_COOKIE, { path: "/" });
}

type MailRow = {
  id: string;
  user_id: string;
  subject: string;
  body: string;
  kind: string;
  meta: string | null;
  read: number;
  created_at: string;
};

export type MailRecord = Omit<MailRow, "read"> & { read: boolean };

function toMail(row: MailRow): MailRecord {
  return { ...row, read: row.read === 1 };
}

export function createMail(
  userId: string,
  subject: string,
  body: string,
  kind = "general",
  meta?: string | null,
): MailRecord {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO mails (id, user_id, subject, body, kind, meta, read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
  ).run(id, userId, subject, body, kind, meta ?? null, createdAt);
  return {
    id,
    user_id: userId,
    subject,
    body,
    kind,
    meta: meta ?? null,
    read: false,
    created_at: createdAt,
  };
}

export function listMails(userId: string): MailRecord[] {
  const rows = db
    .prepare("SELECT * FROM mails WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as MailRow[];
  return rows.map(toMail);
}

export function countUnreadMails(userId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM mails WHERE user_id = ? AND read = 0")
    .get(userId) as { count: number };
  return row.count;
}

export function markMailRead(userId: string, id: string, read: boolean): void {
  db.prepare("UPDATE mails SET read = ? WHERE id = ? AND user_id = ?").run(
    read ? 1 : 0,
    id,
    userId,
  );
}

export function markAllMailsRead(userId: string): void {
  db.prepare("UPDATE mails SET read = 1 WHERE user_id = ? AND read = 0").run(userId);
}

export function deleteMail(userId: string, id: string): void {
  db.prepare("DELETE FROM mails WHERE id = ? AND user_id = ?").run(id, userId);
}

export function clearMails(userId: string): void {
  db.prepare("DELETE FROM mails WHERE user_id = ?").run(userId);
}

function toBot(row: BotRow): Bot {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    platform: row.platform,
    username: row.username,
    flow: JSON.parse(row.flow) as unknown,
    is_active: row.is_active === 1,
    created_at: row.created_at,
  };
}

export function listBots(userId: string): Bot[] {
  const rows = db
    .prepare("SELECT * FROM bots WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as BotRow[];
  return rows.map(toBot);
}

export function getBot(userId: string, id: string): Bot | null {
  const row = db.prepare("SELECT * FROM bots WHERE id = ? AND user_id = ?").get(id, userId) as
    BotRow | undefined;
  return row ? toBot(row) : null;
}

export function createBot(
  userId: string,
  name: string,
  platform: string,
  flow: unknown = { commands: [] },
): Bot {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO bots (id, user_id, name, platform, created_at, flow) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, userId, name, platform, createdAt, JSON.stringify(flow));
  return {
    id,
    user_id: userId,
    name,
    platform,
    username: null,
    flow,
    is_active: false,
    created_at: createdAt,
  };
}

export function updateBotFlow(userId: string, id: string, flow: unknown): void {
  db.prepare("UPDATE bots SET flow = ? WHERE id = ? AND user_id = ?").run(
    JSON.stringify(flow),
    id,
    userId,
  );
}

export function deleteBot(userId: string, id: string): void {
  db.prepare("DELETE FROM bots WHERE id = ? AND user_id = ?").run(id, userId);
}

/** Client IP for rate-limit buckets; X-Forwarded-For only behind a trusted proxy. */
export function clientIp(): string {
  return getRequestIP({ xForwardedFor: true }) ?? "unknown";
}

function readRateState(bucket: string): RateState | undefined {
  const row = db
    .prepare("SELECT attempts, window_start AS windowStart FROM auth_rate_limits WHERE bucket = ?")
    .get(bucket) as RateState | undefined;
  return row;
}

function writeRateState(bucket: string, state: RateState): void {
  db.prepare(
    `INSERT INTO auth_rate_limits (bucket, attempts, window_start) VALUES (?, ?, ?)
     ON CONFLICT(bucket) DO UPDATE SET attempts = excluded.attempts, window_start = excluded.window_start`,
  ).run(bucket, state.attempts, state.windowStart);
}

export function clearRateLimit(bucket: string): void {
  db.prepare("DELETE FROM auth_rate_limits WHERE bucket = ?").run(bucket);
}

/**
 * Persist one attempt for `bucket` and report whether the caller is blocked.
 * `decide` maps the stored state to the next decision (see auth-rate.ts).
 */
export function applyRateLimit(
  bucket: string,
  decide: (
    state: RateState | undefined,
    now: number,
  ) => { state: RateState; blocked: boolean; retryAfterMs: number },
): { blocked: boolean; retryAfterMs: number } {
  const now = Date.now();
  const decision = decide(readRateState(bucket), now);
  if (!decision.blocked) writeRateState(bucket, decision.state);
  return { blocked: decision.blocked, retryAfterMs: decision.retryAfterMs };
}

/** Guard helper: throws a Russian user-facing error when the bucket is over its rule. */
export function enforceRateLimit(bucket: string, rule: RateLimitRule): void {
  const result = applyRateLimit(bucket, (state, now) => nextRateDecision(state, now, rule));
  if (result.blocked) {
    const minutes = Math.max(1, Math.ceil(result.retryAfterMs / 60_000));
    throw new Error(`Слишком много попыток. Попробуйте через ${minutes} мин.`);
  }
}
