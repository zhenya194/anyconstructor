// Server-only SQLite layer (node:sqlite). Reach it via dynamic import inside
// server-fn handlers — a top-level import would drag Node APIs into the client.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";

import type { SessionUser } from "./auth";
import type { Bot } from "./bots";

const DB_PATH = path.resolve(process.cwd(), "data", "app.db");
mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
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
`);

const SESSION_COOKIE = "session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const SESSION_TTL_MS = SESSION_MAX_AGE * 1000;

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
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

export function createUser(email: string, password: string, displayName: string | null): SessionUser {
  const id = randomUUID();
  db.prepare("INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    email,
    hashPassword(password),
    displayName,
    new Date().toISOString(),
  );
  return { id, email, display_name: displayName };
}

export function updateUserPassword(userId: string, password: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), userId);
}

export function updateUserName(userId: string, displayName: string | null): void {
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(displayName, userId);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date(now).toISOString());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(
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
      "SELECT u.id, u.email, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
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
  const rows = db.prepare("SELECT * FROM bots WHERE user_id = ? ORDER BY created_at DESC").all(userId) as BotRow[];
  return rows.map(toBot);
}

export function getBot(userId: string, id: string): Bot | null {
  const row = db.prepare("SELECT * FROM bots WHERE id = ? AND user_id = ?").get(id, userId) as BotRow | undefined;
  return row ? toBot(row) : null;
}

export function createBot(userId: string, name: string, platform: string): Bot {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare("INSERT INTO bots (id, user_id, name, platform, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    userId,
    name,
    platform,
    createdAt,
  );
  return {
    id,
    user_id: userId,
    name,
    platform,
    username: null,
    flow: { commands: [] },
    is_active: false,
    created_at: createdAt,
  };
}

export function updateBotFlow(userId: string, id: string, flow: unknown): void {
  db.prepare("UPDATE bots SET flow = ? WHERE id = ? AND user_id = ?").run(JSON.stringify(flow), id, userId);
}

export function deleteBot(userId: string, id: string): void {
  db.prepare("DELETE FROM bots WHERE id = ? AND user_id = ?").run(id, userId);
}
