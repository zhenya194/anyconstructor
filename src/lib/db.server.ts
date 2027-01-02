// Server-only SQLite layer (node:sqlite). Reach it via dynamic import inside
// server-fn handlers — a top-level import would drag Node APIs into the client.
import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  deleteCookie,
  getCookie,
  getRequestHeader,
  getRequestIP,
  setCookie,
} from "@tanstack/react-start/server";

import { summarizeFlowChange, type BotAuditAction, type BotAuditRecord } from "./audit";
import type {
  BotAnalyticsEventInput,
  BotAnalyticsDaily,
  BotAnalyticsKind,
  BotAnalyticsPeriod,
  BotAnalyticsSummary,
} from "./analytics-events";
import { nextRateDecision, type RateLimitRule, type RateState } from "./auth-rate";
import { appError } from "./errors";
import { createLogger } from "./logger";
import { HOSTING_SAMPLE_INTERVAL_MS, HOSTING_SAMPLE_RETENTION_MS } from "./hosting-uptime";
import { decryptSecret, encryptSecret } from "./secrets-crypto.server";
import type { SessionInfo, SessionUser } from "./auth";
import type { Bot, BotSummary } from "./bots";
import {
  effectivePermissions,
  invitePermissions,
  NO_PERMISSIONS,
  parseCollaboratorRole,
  type BotCapability,
  type BotPermissions,
  type BotRole,
  type CollaboratorRole,
} from "./roles";
import type { TemplateStatus, TemplateVisibility } from "./templates";
import { assertBotQuota, userSearchPattern } from "./user-admin";
import { defaultBotQuota } from "./user-limits.server";
import type { HostingStatus } from "./hosting";
import { parseFlow, type Flow } from "./flow";
import { isResetTokenActive, PASSWORD_RESET_TTL_MS } from "./password-reset";
import {
  createVerificationCode,
  EMAIL_CODE_ATTEMPT_LIMIT,
  EMAIL_CODE_TTL_MS,
  normalizeVerificationCode,
} from "./verification-code";

// `ANYCONSTRUCTOR_DB_PATH` lets integration tests point the layer at a throwaway file.
const DB_PATH = process.env["ANYCONSTRUCTOR_DB_PATH"]
  ? path.resolve(process.env["ANYCONSTRUCTOR_DB_PATH"])
  : path.resolve(process.cwd(), "data", "app.db");
mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

/** Cheap readiness probe: throws when the database cannot answer a query. */
export function pingDatabase(): void {
  db.prepare("SELECT 1").get();
}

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
  `
  CREATE TABLE IF NOT EXISTS bot_collaborators (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE(bot_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS bot_invites (
    id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    accepted_at TEXT
  );
  `,
  `
  ALTER TABLE sessions ADD COLUMN ip TEXT;
  ALTER TABLE sessions ADD COLUMN user_agent TEXT;
  ALTER TABLE sessions ADD COLUMN last_seen TEXT;
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_chat_messages (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('team', 'note', 'direct')),
    recipient_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bot_chat_messages_bot
    ON bot_chat_messages(bot_id, kind, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_templates (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'telegram',
    flow TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_templates_user
    ON bot_templates(user_id, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_audit_log (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    subject TEXT,
    meta TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_audit_log_bot
    ON bot_audit_log(bot_id, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_password_resets_user
    ON password_resets(user_id);
  `,
  `
  ALTER TABLE sessions ADD COLUMN public_id TEXT;
  UPDATE sessions SET public_id = lower(hex(randomblob(16))) WHERE public_id IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_public_id ON sessions(public_id);
  `,
  // Former sheet-music schema slot. Kept as a no-op so migration versions do not shift;
  // existing databases may still hold the unused table.
  `
  SELECT 1;
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_secrets (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    value_enc TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(bot_id, name)
  );
  CREATE INDEX IF NOT EXISTS idx_bot_secrets_bot
    ON bot_secrets(bot_id);
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_ai_messages (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bot_ai_messages_bot_user
    ON bot_ai_messages(bot_id, user_id, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_hostings (
    bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'stopped',
    pid INTEGER,
    started_at TEXT,
    stopped_at TEXT,
    last_error TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_hostings_user
    ON bot_hostings(user_id, status);
  `,
  `
  ALTER TABLE bot_templates ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';

  CREATE INDEX IF NOT EXISTS idx_bot_templates_public
    ON bot_templates(visibility, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS email_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_hash TEXT NOT NULL UNIQUE,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK(purpose IN ('login', 'signup')),
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_email_codes_user
    ON email_codes(user_id, created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS bot_versions (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    flow TEXT NOT NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_versions_bot
    ON bot_versions(bot_id, created_at);

  ALTER TABLE bot_hostings ADD COLUMN version_id TEXT;
  `,
  `
  ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free';
  UPDATE users SET plan = 'free' WHERE plan IS NULL OR plan = '';
  `,
  `
  ALTER TABLE bot_collaborators ADD COLUMN role TEXT NOT NULL DEFAULT 'editor';
  ALTER TABLE bot_collaborators ADD COLUMN can_host INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_collaborators ADD COLUMN can_secrets INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_collaborators ADD COLUMN can_invite INTEGER NOT NULL DEFAULT 0;

  ALTER TABLE bot_invites ADD COLUMN role TEXT NOT NULL DEFAULT 'editor';
  ALTER TABLE bot_invites ADD COLUMN can_host INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_invites ADD COLUMN can_secrets INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_invites ADD COLUMN can_invite INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_invites ADD COLUMN expires_at TEXT;
  UPDATE bot_invites
  SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+7 days')
  WHERE expires_at IS NULL;
  `,
  `
  -- Desired state survives a server restart: a bot the user started is brought
  -- back up by the hosting reconciler; an explicit stop clears it.
  ALTER TABLE bot_hostings ADD COLUMN desired_running INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_hostings ADD COLUMN restart_attempts INTEGER NOT NULL DEFAULT 0;

  -- Bots that were running before the upgrade stay desired-running, so the
  -- first server start after the migration brings them back.
  UPDATE bot_hostings SET desired_running = 1
  WHERE status IN ('running', 'starting');

  CREATE TABLE IF NOT EXISTS bot_hosting_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    run_id TEXT,
    created_at TEXT NOT NULL,
    line TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_hosting_logs_bot
    ON bot_hosting_logs(bot_id, id);
  `,
  `
  ALTER TABLE bot_templates ADD COLUMN description TEXT NOT NULL DEFAULT '';
  ALTER TABLE bot_templates ADD COLUMN features TEXT NOT NULL DEFAULT '[]';
  `,
  `
  -- Revision stamp for optimistic concurrency: two collaborators saving at the
  -- same time no longer silently overwrite each other (last-write-wins).
  ALTER TABLE bots ADD COLUMN updated_at TEXT;
  UPDATE bots SET updated_at = created_at WHERE updated_at IS NULL;
  CREATE INDEX IF NOT EXISTS idx_bots_updated ON bots(updated_at);
  `,
  `
  -- The built-in administrator account is flagged here; the account itself is
  -- seeded from ADMIN_EMAIL/ADMIN_PASSWORD on every server start.
  ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- Public templates must be reviewed before they reach the marketplace.
  -- Existing public templates stay live (approved); new submissions start pending.
  ALTER TABLE bot_templates ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';

  CREATE INDEX IF NOT EXISTS idx_bot_templates_status
    ON bot_templates(status, created_at);
  `,
  `
  -- Operational bot-hosting knobs moved out of .env into the admin panel.
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- Delivery mode and webhook bookkeeping (Telegram only; Discord stays on the gateway).
  ALTER TABLE bot_hostings ADD COLUMN mode TEXT NOT NULL DEFAULT 'polling';
  ALTER TABLE bot_hostings ADD COLUMN webhook_secret TEXT;
  ALTER TABLE bot_hostings ADD COLUMN webhook_port INTEGER;
  -- Lifetime restart counter and the latest health-check result for monitoring.
  ALTER TABLE bot_hostings ADD COLUMN restarts INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_hostings ADD COLUMN health_ok INTEGER;
  ALTER TABLE bot_hostings ADD COLUMN health_checked_at TEXT;
  ALTER TABLE bot_hostings ADD COLUMN health_error TEXT;

  -- Hosting alerts shown to the owner and in the admin monitoring view.
  CREATE TABLE IF NOT EXISTS bot_hosting_alerts (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'error',
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_hosting_alerts_bot
    ON bot_hosting_alerts(bot_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_bot_hosting_alerts_created
    ON bot_hosting_alerts(created_at);
  `,
  `
  -- Subscription plans were removed; drop the leftover account column.
  ALTER TABLE users DROP COLUMN plan;
  `,
  `
  -- Administrator controls: block an account and override its bot allowance.
  -- bot_quota NULL means the built-in DEFAULT_BOT_QUOTA applies.
  ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN ban_reason TEXT;
  ALTER TABLE users ADD COLUMN banned_at TEXT;
  ALTER TABLE users ADD COLUMN bot_quota INTEGER;

  CREATE INDEX IF NOT EXISTS idx_users_banned ON users(is_banned);
  `,
  `
  -- Pending "change email" requests. The code is mailed to the NEW address and
  -- only a confirmed code rewrites users.email, so a typo cannot lock the owner
  -- out of the account.
  CREATE TABLE IF NOT EXISTS email_changes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge_hash TEXT NOT NULL UNIQUE,
    code_hash TEXT NOT NULL,
    new_email TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_email_changes_user
    ON email_changes(user_id, created_at);
  `,
  `
  -- Media files uploaded from the «Сообщение» block (photo/video/GIF/document/
  -- audio/sticker). The bytes live in data/media/<bot_id>/<id><ext>; this table
  -- keeps the metadata the flow references by asset id (media.file).
  CREATE TABLE IF NOT EXISTS bot_media (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    ext TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_media_bot ON bot_media(bot_id, created_at);
  `,
  `
  -- Bot analytics (editor «Аналитика» panel): one row per event processed by
  -- the hosted bot. The generated bot prints an __AC_ANALYTICS__ service line
  -- (kind, user id, command name — never message text); hosting parses it out
  -- of the output stream and records the event here.
  CREATE TABLE IF NOT EXISTS bot_analytics_events (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('message', 'command', 'callback')),
    user_id TEXT,
    command TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_bot_analytics_events_bot
    ON bot_analytics_events(bot_id, created_at);
  `,
  `
  -- Two more granular grants: reading the bot database and publishing a
  -- template to the marketplace. Existing collaborators keep no access.
  ALTER TABLE bot_collaborators ADD COLUMN can_data INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_collaborators ADD COLUMN can_publish INTEGER NOT NULL DEFAULT 0;

  ALTER TABLE bot_invites ADD COLUMN can_data INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bot_invites ADD COLUMN can_publish INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- Ratings and reviews of marketplace templates. One review per user and
  -- template; template_id is the marketplace card id (builtin:<name> or a
  -- public template id, never a private copy).
  CREATE TABLE IF NOT EXISTS template_reviews (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(template_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_template_reviews_template
    ON template_reviews(template_id, updated_at);
  `,
  `
  ALTER TABLE users ADD COLUMN notify_bot_down INTEGER NOT NULL DEFAULT 1;
  `,
  `
  -- Hosting status snapshots for the uptime history and status chart in the
  -- journal. Rows are deduplicated by interval and pruned to a rolling week.
  CREATE TABLE IF NOT EXISTS bot_hosting_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    health_ok INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bot_hosting_samples_bot
    ON bot_hosting_samples(bot_id, created_at);
  `,
];

/**
 * Databases migrated before commit f0261a9 dropped the mcp_tokens migration
 * entry instead of keeping it as a no-op. That removed an element from the
 * middle of MIGRATIONS, so every later migration shifted down one version while
 * the stored schema_migrations numbers stayed put. The only migration swallowed
 * by the shift is the template description/features one: those databases already
 * had version 22 stamped, so the new SQL at that slot never ran. Add the columns
 * here for them; fresh databases already have them and this is a no-op.
 */
function repairTemplateColumns(database: DatabaseSync): void {
  const columns = new Set(
    (database.prepare("PRAGMA table_info(bot_templates)").all() as { name: string }[]).map(
      (column) => column.name,
    ),
  );
  if (!columns.has("description")) {
    database.exec("ALTER TABLE bot_templates ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.has("features")) {
    database.exec("ALTER TABLE bot_templates ADD COLUMN features TEXT NOT NULL DEFAULT '[]'");
  }
}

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
  repairTemplateColumns(database);
}

migrate(db);

/**
 * Creates or refreshes the built-in administrator account from
 * ADMIN_EMAIL/ADMIN_PASSWORD. Idempotent: every server start syncs the password
 * and keeps the flag, so changing .env is enough to rotate the credentials.
 * Without both variables the app simply has no administrator.
 */
function seedAdminAccount(): void {
  const email = process.env["ADMIN_EMAIL"]?.trim().toLowerCase();
  const password = process.env["ADMIN_PASSWORD"];
  if (!email || !email.includes("@") || !password || password.length < 6) return;
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as
    { id: string } | undefined;
  if (existing) {
    db.prepare("UPDATE users SET is_admin = 1, password_hash = ? WHERE id = ?").run(
      hashPassword(password),
      existing.id,
    );
    return;
  }
  db.prepare(
    "INSERT INTO users (id, email, password_hash, display_name, locale, created_at, is_admin) VALUES (?, ?, ?, ?, ?, ?, 1)",
  ).run(
    randomUUID(),
    email,
    hashPassword(password),
    "Administrator",
    null,
    new Date().toISOString(),
  );
}

seedAdminAccount();

const SESSION_COOKIE = "session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;
const SESSION_TTL_MS = SESSION_MAX_AGE * 1000;

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  locale: string | null;
  is_admin: number;
  is_banned: number;
  ban_reason: string | null;
  banned_at: string | null;
  bot_quota: number | null;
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
  updated_at: string;
};

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    const expected = Buffer.from(hash, "hex");
    // timingSafeEqual throws on length mismatch; a corrupt row must not blow up the login path.
    if (expected.length !== 64) return false;
    return timingSafeEqual(scryptSync(password, salt, 64), expected);
  } catch {
    // Corrupt hex, odd salt, scrypt failure — any error means "no match".
    return false;
  }
}

let dummyHash: string | undefined;

/**
 * Burns one scrypt verify against a lazily-created throwaway hash, so the
 * unknown-account sign-in path costs the same as a real password check.
 */
export function verifyPasswordDummy(password: string): void {
  if (!dummyHash) dummyHash = hashPassword("anyconstructor-dummy-password");
  verifyPassword(password, dummyHash);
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
  return {
    id,
    email,
    display_name: displayName,
    locale,
    is_admin: false,
  };
}

export function verifyUserPassword(userId: string, password: string): boolean {
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId) as
    { password_hash: string } | undefined;
  return row ? verifyPassword(password, row.password_hash) : false;
}

export function updateUserPassword(userId: string, password: string): void {
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), userId);
}

// ---------------------------------------------------------------------------
// Password reset ("forgot password") tokens
// ---------------------------------------------------------------------------

/** Issues a single-use reset token and drops this user's previous pending ones. */
export function createPasswordReset(userId: string): { token: string; expiresAt: string } {
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS).toISOString();
  db.prepare("DELETE FROM password_resets WHERE expires_at <= ?").run(now.toISOString());
  db.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL").run(userId);
  db.prepare(
    "INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(randomUUID(), userId, hashToken(token), expiresAt, now.toISOString());
  return { token, expiresAt };
}

type PasswordResetRow = {
  id: string;
  user_id: string;
  email: string;
  expires_at: string;
  used_at: string | null;
};

/** Resolves a reset token to its account; null when missing, already used or expired. */
export function findActivePasswordReset(
  token: string,
): { id: string; userId: string; email: string } | null {
  const row = db
    .prepare(
      `SELECT r.id, r.user_id, u.email, r.expires_at, r.used_at
       FROM password_resets r
       JOIN users u ON u.id = r.user_id
       WHERE r.token_hash = ?`,
    )
    .get(hashToken(token)) as PasswordResetRow | undefined;
  if (!row || !isResetTokenActive(row)) return null;
  return { id: row.id, userId: row.user_id, email: row.email };
}

/** Sets a new password from a valid token, burns every token and ends all sessions. */
export function consumePasswordReset(token: string, password: string): string | null {
  const reset = findActivePasswordReset(token);
  if (!reset) return null;
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
      hashPassword(password),
      reset.userId,
    );
    db.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ?").run(
      new Date().toISOString(),
      reset.userId,
    );
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(reset.userId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  // Whoever opened the link is signed out as well.
  deleteCookie(SESSION_COOKIE, { path: "/" });
  return reset.userId;
}

/** True when the session cookie of the current request belongs to `userId`. */
function cookieBelongsToUser(userId: string): boolean {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return false;
  const row = db
    .prepare("SELECT 1 AS ok FROM sessions WHERE token_hash = ? AND user_id = ?")
    .get(hashToken(token), userId) as { ok: number } | undefined;
  return row !== undefined;
}

/** Deletes the account with everything it owns (foreign keys cascade) and drops its cookie. */
export function deleteUserAccount(userId: string): void {
  // An administrator deleting another account must keep their own cookie.
  const ownsCookie = cookieBelongsToUser(userId);
  const result = db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  if (Number(result.changes) === 0) throw appError("accountNotFound");
  if (ownsCookie) deleteCookie(SESSION_COOKIE, { path: "/" });
}

/**
 * Everything the account owns, as a plain JSON-safe object for the data export.
 * Never includes the password hash, session tokens, reset tokens or secret
 * values — secret names are listed so the owner knows what to re-enter.
 */
export function exportUserData(userId: string): Record<string, unknown> {
  const user = db
    .prepare("SELECT id, email, display_name, locale, created_at, is_admin FROM users WHERE id = ?")
    .get(userId) as
    | {
        id: string;
        email: string;
        display_name: string | null;
        locale: string | null;
        created_at: string;
        is_admin: number;
      }
    | undefined;
  if (!user) throw appError("accountNotFound");

  const botRows = db
    .prepare(
      `SELECT id, name, platform, username, flow, is_active, created_at, updated_at
       FROM bots WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as {
    id: string;
    name: string;
    platform: string;
    username: string | null;
    flow: string;
    is_active: number;
    created_at: string;
    updated_at: string;
  }[];
  const secretStmt = db.prepare(
    "SELECT name, created_at, updated_at FROM bot_secrets WHERE bot_id = ? ORDER BY name",
  );
  const bots = botRows.map((row) => {
    let flow: unknown = row.flow;
    try {
      flow = JSON.parse(row.flow);
    } catch {
      // Keep the raw string so a malformed flow still appears in the export.
    }
    return {
      id: row.id,
      name: row.name,
      platform: row.platform,
      username: row.username,
      flow,
      is_active: row.is_active === 1,
      created_at: row.created_at,
      updated_at: row.updated_at,
      secret_names: (secretStmt.all(row.id) as { name: string }[]).map((s) => s.name),
    };
  });

  const templates = db
    .prepare(
      `SELECT id, name, platform, description, features, flow, visibility, status, created_at
       FROM bot_templates WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as {
    id: string;
    name: string;
    platform: string;
    description: string;
    features: string;
    flow: string;
    visibility: TemplateVisibility;
    status: TemplateStatus;
    created_at: string;
  }[];

  const mails = db
    .prepare(
      `SELECT id, subject, body, kind, meta, read, created_at
       FROM mails WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as {
    id: string;
    subject: string;
    body: string;
    kind: string;
    meta: string | null;
    read: number;
    created_at: string;
  }[];

  const sessions = db
    .prepare(
      `SELECT public_id AS id, created_at, expires_at, ip, user_agent, last_seen
       FROM sessions WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as Record<string, unknown>[];

  const reviews = db
    .prepare(
      `SELECT template_id, rating, comment, created_at, updated_at
       FROM template_reviews WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as Record<string, unknown>[];

  const collaborations = db
    .prepare(
      `SELECT bot_id, role, can_host, can_secrets, can_invite, can_data, can_publish, created_at
       FROM bot_collaborators WHERE user_id = ? ORDER BY created_at`,
    )
    .all(userId) as Record<string, unknown>[];

  const invites = db
    .prepare(
      `SELECT bot_id, email, role, created_at, expires_at, accepted_at
       FROM bot_invites WHERE invited_by = ? ORDER BY created_at`,
    )
    .all(userId) as Record<string, unknown>[];

  return {
    exported_at: new Date().toISOString(),
    account: { ...user, is_admin: user.is_admin === 1 },
    bots,
    templates: templates.map((row) => {
      let features: unknown = row.features;
      try {
        features = JSON.parse(row.features);
      } catch {
        // Keep the raw string on malformed features.
      }
      return { ...row, features };
    }),
    mails: mails.map((row) => ({ ...row, read: row.read === 1 })),
    sessions,
    reviews,
    collaborations,
    invites,
  };
}

export function updateUserName(userId: string, displayName: string | null): void {
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(displayName, userId);
}

export function updateUserLocale(userId: string, locale: string | null): void {
  db.prepare("UPDATE users SET locale = ? WHERE id = ?").run(locale, userId);
}

/** Email alert preference for bot crashes; enabled by default. */
export function getUserBotDownEmail(userId: string): boolean {
  const row = db.prepare("SELECT notify_bot_down FROM users WHERE id = ?").get(userId) as
    { notify_bot_down: number } | undefined;
  return row ? row.notify_bot_down !== 0 : true;
}

export function updateUserBotDownEmail(userId: string, enabled: boolean): void {
  db.prepare("UPDATE users SET notify_bot_down = ? WHERE id = ?").run(enabled ? 1 : 0, userId);
}

export function getUserLocale(userId: string): string | null {
  const row = db.prepare("SELECT locale FROM users WHERE id = ?").get(userId) as
    { locale: string | null } | undefined;
  return row?.locale ?? null;
}

/** Every account, used by service-wide notices such as legal document updates. */
export function listAllUsers(): { id: string; email: string; locale: string | null }[] {
  return db.prepare("SELECT id, email, locale FROM users ORDER BY created_at").all() as {
    id: string;
    email: string;
    locale: string | null;
  }[];
}

/** Session user by id — used after an email confirmation code resolves the account. */
export function getUserById(userId: string): SessionUser | null {
  const row = db
    .prepare("SELECT id, email, display_name, locale, is_admin FROM users WHERE id = ?")
    .get(userId) as (Omit<SessionUser, "is_admin"> & { is_admin: number }) | undefined;
  return row
    ? {
        ...row,
        locale: row.locale ?? null,
        is_admin: row.is_admin === 1,
      }
    : null;
}

// ---------------------------------------------------------------------------
// Administrator user directory
// ---------------------------------------------------------------------------

export type AdminUserRow = {
  id: string;
  email: string;
  display_name: string | null;
  locale: string | null;
  created_at: string;
  is_admin: number;
  is_banned: number;
  ban_reason: string | null;
  banned_at: string | null;
  bot_quota: number | null;
  owned_bots: number;
  shared_bots: number;
  hosted_bots: number;
  templates: number;
};

const ADMIN_USER_SELECT = `
  SELECT u.id, u.email, u.display_name, u.locale, u.created_at, u.is_admin, u.is_banned,
         u.ban_reason, u.banned_at, u.bot_quota,
         (SELECT COUNT(*) FROM bots b WHERE b.user_id = u.id) AS owned_bots,
         (SELECT COUNT(*) FROM bot_collaborators c WHERE c.user_id = u.id) AS shared_bots,
         (SELECT COUNT(*) FROM bot_hostings h
           WHERE h.user_id = u.id AND h.status IN ('running', 'starting')) AS hosted_bots,
         (SELECT COUNT(*) FROM bot_templates t WHERE t.user_id = u.id) AS templates
  FROM users u`;

const ADMIN_USER_SEARCH =
  "WHERE u.email LIKE ? ESCAPE '\\' OR lower(coalesce(u.display_name, '')) LIKE ? ESCAPE '\\'";

/** Users matching an email/name search, newest first. */
export function listAdminUsers(search: string, limit: number, offset: number): AdminUserRow[] {
  const pattern = userSearchPattern(search);
  return db
    .prepare(
      `${ADMIN_USER_SELECT} ${ADMIN_USER_SEARCH} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
    )
    .all(pattern, pattern, limit, offset) as AdminUserRow[];
}

export function countAdminUsers(search: string): number {
  const pattern = userSearchPattern(search);
  const row = db
    .prepare(`SELECT COUNT(*) AS count FROM users u ${ADMIN_USER_SEARCH}`)
    .get(pattern, pattern) as { count: number };
  return row.count;
}

/** One user with the same counters as the directory row. */
export function getAdminUser(id: string): AdminUserRow | null {
  const row = db.prepare(`${ADMIN_USER_SELECT} WHERE u.id = ?`).get(id) as AdminUserRow | undefined;
  return row ?? null;
}

export type AdminUserBotRow = {
  id: string;
  name: string;
  platform: string;
  is_active: number;
  created_at: string;
  hosting_status: string | null;
  desired_running: number | null;
};

/** Bots owned by one user, with their hosting state when present. */
export function listAdminUserBots(userId: string): AdminUserBotRow[] {
  return db
    .prepare(
      `SELECT b.id, b.name, b.platform, b.is_active, b.created_at,
              h.status AS hosting_status, h.desired_running
       FROM bots b
       LEFT JOIN bot_hostings h ON h.bot_id = b.id
       WHERE b.user_id = ?
       ORDER BY b.created_at DESC`,
    )
    .all(userId) as AdminUserBotRow[];
}

/** Blocks or unblocks an account. Administrators are never blocked. */
export function setUserBanned(userId: string, banned: boolean, reason: string | null): boolean {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE users SET is_banned = ?, ban_reason = ?, banned_at = ?
       WHERE id = ? AND is_admin = 0`,
    )
    .run(banned ? 1 : 0, banned ? reason : null, banned ? now : null, userId);
  return Number(result.changes) > 0;
}

/** Overrides a user's bot allowance; null restores the built-in default. */
export function setUserBotQuota(userId: string, quota: number | null): boolean {
  const result = db.prepare("UPDATE users SET bot_quota = ? WHERE id = ?").run(quota, userId);
  return Number(result.changes) > 0;
}

export function isUserBanned(userId: string): boolean {
  const row = db.prepare("SELECT is_banned FROM users WHERE id = ?").get(userId) as
    { is_banned: number } | undefined;
  return row?.is_banned === 1;
}

/** Throws when the account already owns as many bots as its allowance permits. */
export function enforceBotQuota(userId: string): void {
  const row = db
    .prepare(
      `SELECT bot_quota,
              (SELECT COUNT(*) FROM bots WHERE user_id = users.id) AS owned_bots
       FROM users WHERE id = ?`,
    )
    .get(userId) as { bot_quota: number | null; owned_bots: number } | undefined;
  if (!row) throw appError("accountNotFound");
  assertBotQuota(row.owned_bots, row.bot_quota, defaultBotQuota());
}

/**
 * Bots this account currently asks to keep running, ignoring `excludeBotId`.
 * A crashed bot still counts: it is scheduled to come back and holds a slot.
 */
export function countUserHostedBots(userId: string, excludeBotId?: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS hosted
       FROM bot_hostings
       WHERE user_id = ? AND desired_running = 1 AND bot_id <> ?`,
    )
    .get(userId, excludeBotId ?? "") as { hosted: number } | undefined;
  return row?.hosted ?? 0;
}

// ---------------------------------------------------------------------------
// Email confirmation codes (sign-in and sign-up)
// ---------------------------------------------------------------------------

export type EmailCodePurpose = "login" | "signup";

type EmailCodeRow = {
  id: string;
  user_id: string;
  code_hash: string;
  purpose: EmailCodePurpose;
  attempts: number;
  expires_at: string;
  used_at: string | null;
};

/**
 * Issues a fresh confirmation code for one pending challenge. The unguessable
 * challenge id is returned to the client only after the password check, so the
 * code alone never grants a session. Any earlier pending code is dropped.
 */
export function createEmailCode(
  userId: string,
  purpose: EmailCodePurpose,
): { challengeId: string; code: string; expiresAt: string } {
  const challengeId = randomBytes(24).toString("hex");
  const code = createVerificationCode(randomInt);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS).toISOString();
  db.prepare("DELETE FROM email_codes WHERE expires_at <= ?").run(nowIso);
  db.prepare("DELETE FROM email_codes WHERE user_id = ? AND used_at IS NULL").run(userId);
  db.prepare(
    `INSERT INTO email_codes
       (id, user_id, challenge_hash, code_hash, purpose, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    randomUUID(),
    userId,
    hashToken(challengeId),
    hashPassword(code),
    purpose,
    expiresAt,
    nowIso,
  );
  return { challengeId, code, expiresAt };
}

/** An unused, unexpired, not-burnt challenge row; null otherwise. */
function activeEmailCode(challengeId: string): EmailCodeRow | undefined {
  const row = db
    .prepare("SELECT * FROM email_codes WHERE challenge_hash = ?")
    .get(hashToken(challengeId)) as EmailCodeRow | undefined;
  if (!row || row.used_at) return undefined;
  const expires = Date.parse(row.expires_at);
  if (!Number.isFinite(expires) || expires <= Date.now()) return undefined;
  if (row.attempts >= EMAIL_CODE_ATTEMPT_LIMIT) return undefined;
  return row;
}

/** Checks a code against its challenge; returns the account once it matches. */
export function verifyEmailCode(
  challengeId: string,
  rawCode: string,
): { userId: string; purpose: EmailCodePurpose } | null {
  const code = normalizeVerificationCode(rawCode);
  const row = activeEmailCode(challengeId);
  if (!code || !row) return null;
  if (!verifyPassword(code, row.code_hash)) {
    db.prepare("UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    return null;
  }
  db.prepare("UPDATE email_codes SET used_at = ? WHERE user_id = ?").run(
    new Date().toISOString(),
    row.user_id,
  );
  return { userId: row.user_id, purpose: row.purpose };
}

/** Replaces the code of a still-pending challenge ("resend code"). */
export function refreshEmailCode(
  challengeId: string,
): { userId: string; code: string; expiresAt: string } | null {
  const row = activeEmailCode(challengeId);
  if (!row) return null;
  const code = createVerificationCode(randomInt);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS).toISOString();
  db.prepare(
    "UPDATE email_codes SET code_hash = ?, attempts = 0, expires_at = ?, created_at = ? WHERE id = ?",
  ).run(hashPassword(code), expiresAt, now.toISOString(), row.id);
  return { userId: row.user_id, code, expiresAt };
}

// ---------------------------------------------------------------------------
// Email address change (confirmed by a code sent to the NEW address)
// ---------------------------------------------------------------------------

type EmailChangeRow = {
  id: string;
  user_id: string;
  new_email: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  used_at: string | null;
};

/** Issues a code for moving an account to `newEmail`; drops earlier pending ones. */
export function createEmailChange(
  userId: string,
  newEmail: string,
): { challengeId: string; code: string; expiresAt: string } {
  const challengeId = randomBytes(24).toString("hex");
  const code = createVerificationCode(randomInt);
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS).toISOString();
  db.prepare("DELETE FROM email_changes WHERE expires_at <= ?").run(nowIso);
  db.prepare("DELETE FROM email_changes WHERE user_id = ? AND used_at IS NULL").run(userId);
  db.prepare(
    `INSERT INTO email_changes
       (id, user_id, challenge_hash, code_hash, new_email, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    randomUUID(),
    userId,
    hashToken(challengeId),
    hashPassword(code),
    newEmail,
    expiresAt,
    nowIso,
  );
  return { challengeId, code, expiresAt };
}

/** An unused, unexpired, not-burnt email-change challenge; null otherwise. */
function activeEmailChange(challengeId: string): EmailChangeRow | undefined {
  const row = db
    .prepare("SELECT * FROM email_changes WHERE challenge_hash = ?")
    .get(hashToken(challengeId)) as EmailChangeRow | undefined;
  if (!row || row.used_at) return undefined;
  const expires = Date.parse(row.expires_at);
  if (!Number.isFinite(expires) || expires <= Date.now()) return undefined;
  if (row.attempts >= EMAIL_CODE_ATTEMPT_LIMIT) return undefined;
  return row;
}

export type EmailChangeResult =
  | { ok: true; userId: string; oldEmail: string; newEmail: string }
  | { ok: false; reason: "invalid" | "taken" | "banned" };

/**
 * Checks the mailed code and, in one transaction, moves the account to the new
 * address. The address is re-checked here because it may have been taken after
 * the request was made. A successful code is burnt either way.
 */
export function confirmEmailChange(challengeId: string, rawCode: string): EmailChangeResult {
  const code = normalizeVerificationCode(rawCode);
  const row = activeEmailChange(challengeId);
  if (!code || !row) return { ok: false, reason: "invalid" };
  if (!verifyPassword(code, row.code_hash)) {
    db.prepare("UPDATE email_changes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    return { ok: false, reason: "invalid" };
  }
  const nowIso = new Date().toISOString();
  const taken = db
    .prepare("SELECT id FROM users WHERE email = ? AND id != ?")
    .get(row.new_email, row.user_id) as { id: string } | undefined;
  if (taken) {
    db.prepare("UPDATE email_changes SET used_at = ? WHERE id = ?").run(nowIso, row.id);
    return { ok: false, reason: "taken" };
  }
  const owner = db.prepare("SELECT email, is_banned FROM users WHERE id = ?").get(row.user_id) as
    { email: string; is_banned: number } | undefined;
  if (!owner) return { ok: false, reason: "invalid" };
  // A blocked account must not be able to complete a pending email change.
  if (owner.is_banned === 1) return { ok: false, reason: "banned" };
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE users SET email = ? WHERE id = ?").run(row.new_email, row.user_id);
    db.prepare("UPDATE email_changes SET used_at = ? WHERE user_id = ?").run(nowIso, row.user_id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return { ok: true, userId: row.user_id, oldEmail: owner.email, newEmail: row.new_email };
}

/** Replaces the code of a still-pending email change ("resend code"). */
export function refreshEmailChangeCode(
  challengeId: string,
): { userId: string; newEmail: string; code: string; expiresAt: string } | null {
  const row = activeEmailChange(challengeId);
  if (!row) return null;
  const code = createVerificationCode(randomInt);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS).toISOString();
  db.prepare(
    "UPDATE email_changes SET code_hash = ?, attempts = 0, expires_at = ?, created_at = ? WHERE id = ?",
  ).run(hashPassword(code), expiresAt, now.toISOString(), row.id);
  return { userId: row.user_id, newEmail: row.new_email, code, expiresAt };
}

/**
 * Public origin used in emails. APP_BASE_URL wins. Deriving it from the request
 * Host header is only a development fallback: behind a misconfigured proxy that
 * header is attacker-controllable, which would let someone poison the link in
 * a password-reset mail. Production therefore requires an explicit origin.
 */
export function appBaseUrl(): string {
  const configured = process.env["APP_BASE_URL"]?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env["NODE_ENV"] === "production") {
    throw new Error("APP_BASE_URL must be set in production");
  }
  const host = getRequestHeader("host");
  const forwarded = getRequestHeader("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwarded === "https" ? "https" : "http";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const publicId = randomBytes(16).toString("hex");
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowIso);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at, ip, user_agent, last_seen, public_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    hashToken(token),
    userId,
    new Date(now + SESSION_TTL_MS).toISOString(),
    nowIso,
    clientIp(),
    requestUserAgent(),
    nowIso,
    publicId,
  );
  return token;
}

/** Browser user-agent of the current request, truncated to keep the DB tidy. */
function requestUserAgent(): string | null {
  const ua = getRequestHeader("user-agent");
  if (!ua) return null;
  return ua.slice(0, 200);
}

/** Updates `last_seen` at most once a minute to avoid a write on every request. */
function touchSession(tokenHash: string, lastSeen: string | null): void {
  const now = Date.now();
  const previous = lastSeen ? Date.parse(lastSeen) : Number.NaN;
  if (Number.isFinite(previous) && now - previous < 60_000) return;
  db.prepare("UPDATE sessions SET last_seen = ? WHERE token_hash = ?").run(
    new Date(now).toISOString(),
    tokenHash,
  );
}

function userByToken(token: string): SessionUser | null {
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.locale, u.is_admin, s.last_seen
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_banned = 0`,
    )
    .get(tokenHash, new Date().toISOString()) as
    (Omit<SessionUser, "is_admin"> & { is_admin: number; last_seen: string | null }) | undefined;
  if (!row) return null;
  touchSession(tokenHash, row.last_seen);
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    locale: row.locale,
    is_admin: row.is_admin === 1,
  };
}

export function currentSessionUser(): SessionUser | null {
  const token = getCookie(SESSION_COOKIE);
  return token ? userByToken(token) : null;
}

/**
 * Resolves a session outside the TanStack request context (the raw realtime
 * endpoint in `src/server.ts` runs before the router, so `getCookie` is not
 * available there and the cookie has to be read from the header by the caller).
 */
export function sessionUserFromToken(token: string | null | undefined): SessionUser | null {
  return token ? userByToken(token) : null;
}

export function setSessionCookie(token: string): void {
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env["NODE_ENV"] === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function destroyCurrentSession(): void {
  const token = getCookie(SESSION_COOKIE);
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  deleteCookie(SESSION_COOKIE, { path: "/" });
}

type SessionRow = {
  public_id: string;
  created_at: string;
  expires_at: string;
  ip: string | null;
  user_agent: string | null;
  last_seen: string | null;
};

/** Active logins of a user, newest first; marks the session of the current request. */
export function listUserSessions(userId: string): SessionInfo[] {
  const token = getCookie(SESSION_COOKIE);
  let currentPublicId: string | null = null;
  if (token) {
    const row = db
      .prepare("SELECT public_id FROM sessions WHERE token_hash = ?")
      .get(hashToken(token)) as { public_id: string | null } | undefined;
    currentPublicId = row?.public_id ?? null;
  }
  const rows = db
    .prepare(
      `SELECT public_id, created_at, expires_at, ip, user_agent, last_seen
       FROM sessions
       WHERE user_id = ? AND expires_at > ?
       ORDER BY created_at DESC`,
    )
    .all(userId, new Date().toISOString()) as SessionRow[];
  return rows.map((row) => ({
    id: row.public_id,
    created_at: row.created_at,
    expires_at: row.expires_at,
    ip: row.ip,
    user_agent: row.user_agent,
    last_seen: row.last_seen,
    current: row.public_id === currentPublicId,
  }));
}

/** Ends one session of this user; returns false when it no longer exists. */
export function revokeSession(userId: string, id: string): boolean {
  const row = db
    .prepare("SELECT token_hash FROM sessions WHERE public_id = ? AND user_id = ?")
    .get(id, userId) as { token_hash: string } | undefined;
  if (!row) return false;
  db.prepare("DELETE FROM sessions WHERE public_id = ? AND user_id = ?").run(id, userId);
  // Revoking the current device must also drop its cookie.
  const token = getCookie(SESSION_COOKIE);
  if (token && hashToken(token) === row.token_hash) deleteCookie(SESSION_COOKIE, { path: "/" });
  return true;
}

/** Ends every session of this user except the one of the current request; returns the number ended. */
export function destroyOtherSessions(userId: string): number {
  const token = getCookie(SESSION_COOKIE);
  if (token) {
    const result = db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
      .run(userId, hashToken(token));
    return Number(result.changes);
  }
  const result = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  return Number(result.changes);
}

/** Ends every session of this user and clears the cookie only for that user's browser. */
export function destroyAllSessions(userId: string): number {
  // An administrator ending another user's sessions stays signed in.
  const ownsCookie = cookieBelongsToUser(userId);
  const result = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  if (ownsCookie) deleteCookie(SESSION_COOKIE, { path: "/" });
  return Number(result.changes);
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
    .prepare("SELECT * FROM mails WHERE user_id = ? ORDER BY created_at DESC LIMIT 200")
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

const log = createLogger({ component: "db" });
const EMPTY_FLOW: Flow = { commands: [], init: [], layout: {}, initPos: { c: 0, r: 0 } };

/**
 * Parses a stored bot flow. A corrupted or unparseable row must not brick the
 * bot (every access check goes through getBot, including deleteBot): log it and
 * behave like an empty flow, matching how corrupt templates are handled.
 */
function parseStoredFlow(raw: string, botId: string): Flow {
  try {
    return parseFlow(JSON.parse(raw) as unknown);
  } catch (err) {
    log.error("Stored bot flow is unreadable; using an empty flow", { err, botId });
    return structuredClone(EMPTY_FLOW);
  }
}

function toBot(row: BotRow, role: BotRole = "owner", permissions?: BotPermissions | null): Bot {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    platform: row.platform,
    username: row.username,
    flow: parseStoredFlow(row.flow, row.id),
    is_active: row.is_active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    role,
    permissions: effectivePermissions(role, permissions),
    shared: role !== "owner",
  };
}

/** List rows without the flow column — the dashboard never reads it. */
type BotSummaryRow = Omit<BotRow, "flow">;

function toBotSummary(
  row: BotSummaryRow,
  role: BotRole = "owner",
  permissions?: BotPermissions | null,
): BotSummary {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    platform: row.platform,
    username: row.username,
    is_active: row.is_active === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    role,
    permissions: effectivePermissions(role, permissions),
    shared: role !== "owner",
  };
}

export function listBots(userId: string): BotSummary[] {
  const owned = db
    .prepare(
      "SELECT id, user_id, name, platform, username, is_active, created_at, updated_at FROM bots WHERE user_id = ? ORDER BY created_at DESC",
    )
    .all(userId) as BotSummaryRow[];
  const shared = db
    .prepare(
      `SELECT b.id, b.user_id, b.name, b.platform, b.username, b.is_active, b.created_at, b.updated_at,
              c.role, c.can_host, c.can_secrets, c.can_invite, c.can_data, c.can_publish
       FROM bots b
       JOIN bot_collaborators c ON c.bot_id = b.id
       WHERE c.user_id = ?
       ORDER BY b.created_at DESC`,
    )
    .all(userId) as (BotSummaryRow & CollaboratorSettingsRow)[];
  return [
    ...owned.map((r) => toBotSummary(r, "owner")),
    ...shared.map((r) => toBotSummary(r, rowRole(r), rowPermissions(r))),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function fetchBotRow(id: string): BotRow | undefined {
  return db.prepare("SELECT * FROM bots WHERE id = ?").get(id) as BotRow | undefined;
}

/** Returns the bot when `userId` owns it or collaborates on it; otherwise null. */
export function getBot(userId: string, id: string): Bot | null {
  const row = fetchBotRow(id);
  if (!row) return null;
  if (row.user_id === userId) return toBot(row, "owner");
  const member = getCollaboratorSettings(id, userId);
  if (member) return toBot(row, member.role, member.permissions);
  return null;
}

/** Returns any bot for the public widget runtime; no user check by design. */
export function getBotForWidget(id: string): Bot | null {
  const row = fetchBotRow(id);
  return row ? toBot(row, "owner") : null;
}

export type BotAccess = {
  bot: Bot;
  role: BotRole;
  permissions: BotPermissions;
};

/** Like getBot but throws a coded user-facing error when access is denied (the client localizes it). */
export function requireBotAccess(userId: string, id: string): BotAccess {
  const bot = getBot(userId, id);
  if (!bot) throw appError("botNotFound");
  const role = bot.role ?? "owner";
  return { bot, role, permissions: effectivePermissions(role, bot.permissions) };
}

function hasCapability(
  role: BotRole,
  permissions: BotPermissions,
  capability: BotCapability,
): boolean {
  if (role === "owner") return true;
  if (capability === "edit") return role === "editor";
  if (role === "viewer") return false;
  return permissions[capability];
}

/**
 * Requires one capability: `edit` for flow changes, `host`/`secrets`/`invite`
 * for the granular editor permissions (viewers never get them).
 */
export function requireBotCapability(
  userId: string,
  id: string,
  capability: BotCapability,
): BotAccess {
  const access = requireBotAccess(userId, id);
  if (!hasCapability(access.role, access.permissions, capability)) {
    throw appError("permissionDenied");
  }
  return access;
}

export function requireBotOwner(userId: string, id: string): Bot {
  const row = fetchBotRow(id);
  if (!row) throw appError("botNotFound");
  if (row.user_id !== userId) throw appError("ownerOnly");
  return toBot(row, "owner");
}

export function createBot(
  userId: string,
  name: string,
  platform: string,
  flow: unknown = { commands: [] },
): Bot {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const parsed = parseFlow(flow);
  db.prepare(
    "INSERT INTO bots (id, user_id, name, platform, created_at, updated_at, flow) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(id, userId, name, platform, createdAt, createdAt, JSON.stringify(parsed));
  return {
    id,
    user_id: userId,
    name,
    platform,
    username: null,
    flow: parsed,
    is_active: false,
    created_at: createdAt,
    updated_at: createdAt,
    role: "owner",
    shared: false,
  };
}

export function updateBotName(userId: string, id: string, name: string): void {
  const { bot } = requireBotCapability(userId, id, "edit");
  if (bot.name === name) return;
  db.prepare("UPDATE bots SET name = ?, updated_at = ? WHERE id = ?").run(
    name,
    new Date().toISOString(),
    bot.id,
  );
  logBotAudit(bot.id, userId, "bot_renamed", name);
}

/**
 * Persists a flow edit and returns the new revision stamp. When `baseUpdatedAt`
 * is given, the write only lands if nobody else saved since that revision;
 * otherwise it throws `flowConflict` instead of overwriting the other edit.
 */
export function updateBotFlow(
  userId: string,
  id: string,
  flow: unknown,
  baseUpdatedAt?: string,
): string {
  const { bot } = requireBotCapability(userId, id, "edit");
  const before = parseFlow(bot.flow);
  const after = parseFlow(flow);
  const updatedAt = new Date().toISOString();
  if (baseUpdatedAt !== undefined) {
    const result = db
      .prepare("UPDATE bots SET flow = ?, updated_at = ? WHERE id = ? AND updated_at = ?")
      .run(JSON.stringify(after), updatedAt, bot.id, baseUpdatedAt);
    if (Number(result.changes) === 0) throw appError("flowConflict");
  } else {
    db.prepare("UPDATE bots SET flow = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(after),
      updatedAt,
      bot.id,
    );
  }
  // Autosave may re-save an unchanged flow; only real content edits go to the journal.
  const summary = summarizeFlowChange(before, after);
  if (summary.changed) logBotAudit(bot.id, userId, "flow_updated", null, summary);
  return updatedAt;
}

export function deleteBot(userId: string, id: string): void {
  requireBotOwner(userId, id);
  db.prepare("DELETE FROM bots WHERE id = ?").run(id);
}

// ---------------------------------------------------------------------------
// Saved versions: named snapshots of a bot's flow (see the «Версии» tab)
// ---------------------------------------------------------------------------

export type BotVersionSummary = {
  id: string;
  name: string;
  created_at: string;
  /** Display name of the user who saved the snapshot, if still known. */
  author: string | null;
};

export type BotVersionRecord = BotVersionSummary & { flow: unknown };

type BotVersionRow = {
  id: string;
  name: string;
  created_at: string;
  author: string | null;
  flow: string;
};

const VERSION_SELECT = `
  SELECT v.id, v.name, v.created_at, v.flow,
         COALESCE(NULLIF(u.display_name, ''), u.email) AS author
  FROM bot_versions v
  LEFT JOIN users u ON u.id = v.created_by`;

/** Version summaries of one bot, newest first (without the flow payload). */
export function listBotVersions(botId: string): BotVersionSummary[] {
  return db
    .prepare(
      `SELECT v.id, v.name, v.created_at,
              COALESCE(NULLIF(u.display_name, ''), u.email) AS author
       FROM bot_versions v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.bot_id = ?
       ORDER BY v.created_at DESC`,
    )
    .all(botId) as BotVersionSummary[];
}

/** One saved version including its flow; null when it does not belong to the bot. */
export function getBotVersion(botId: string, versionId: string): BotVersionRecord | null {
  const row = db
    .prepare(`${VERSION_SELECT} WHERE v.bot_id = ? AND v.id = ?`)
    .get(botId, versionId) as BotVersionRow | undefined;
  if (!row) return null;
  let flow: unknown = null;
  try {
    flow = JSON.parse(row.flow) as unknown;
  } catch {
    flow = null;
  }
  return { id: row.id, name: row.name, created_at: row.created_at, author: row.author, flow };
}

/** Name of a saved version, for showing which snapshot is hosted. */
export function getBotVersionName(botId: string, versionId: string): string | null {
  const row = db
    .prepare("SELECT name FROM bot_versions WHERE bot_id = ? AND id = ?")
    .get(botId, versionId) as { name: string } | undefined;
  return row?.name ?? null;
}

export function createBotVersion(
  botId: string,
  name: string,
  flow: unknown,
  createdBy: string | null,
): BotVersionSummary {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO bot_versions (id, bot_id, name, flow, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, botId, name, JSON.stringify(flow), createdBy, createdAt);
  return { id, name, created_at: createdAt, author: null };
}

// ---------------------------------------------------------------------------
// Audit trail: who changed the flow, invited or removed co-authors, etc.
// ---------------------------------------------------------------------------

type BotAuditRow = {
  id: string;
  bot_id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  subject: string | null;
  meta: string | null;
  created_at: string;
};

/** Appends one journal entry; `meta` is stored as JSON and parsed back on read. */
export function logBotAudit(
  botId: string,
  actorId: string | null,
  action: BotAuditAction,
  subject: string | null = null,
  meta: unknown = null,
): void {
  db.prepare(
    `INSERT INTO bot_audit_log (id, bot_id, actor_id, action, subject, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    botId,
    actorId,
    action,
    subject,
    meta === null ? null : JSON.stringify(meta),
    new Date().toISOString(),
  );
}

/** Records one sandbox command run in the bot's project journal. */
export function recordSimulationRun(userId: string, botId: string, commandName: string): void {
  requireBotAccess(userId, botId);
  const subject = commandName.trim().slice(0, 120) || null;
  logBotAudit(botId, userId, "simulation_run", subject);
}

/** Audit entries of one bot, newest first, with the actor's display name resolved. */
export function listBotAudit(botId: string, limit = 200): BotAuditRecord[] {
  const rows = db
    .prepare(
      `SELECT a.id, a.bot_id, a.actor_id, a.action, a.subject, a.meta, a.created_at,
              COALESCE(NULLIF(u.display_name, ''), u.email) AS actor_name,
              u.email AS actor_email
       FROM bot_audit_log a
       LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.bot_id = ?
       ORDER BY a.created_at DESC
       LIMIT ?`,
    )
    .all(botId, limit) as BotAuditRow[];
  return rows.map((row) => {
    let meta: BotAuditRecord["meta"] = null;
    if (row.meta) {
      try {
        meta = JSON.parse(row.meta) as BotAuditRecord["meta"];
      } catch {
        meta = null;
      }
    }
    return { ...row, meta };
  });
}

// ---------------------------------------------------------------------------
// Saved templates (user-made flows reused when creating bots)
// ---------------------------------------------------------------------------

export type { TemplateStatus, TemplateVisibility };

export type SavedTemplate = {
  id: string;
  name: string;
  platform: string;
  /** Short public description written by the author. */
  description: string;
  /** Highlighted capabilities of the template. */
  features: string[];
  /** Number of handlers in the stored flow; shown on the template card. */
  commandCount: number;
  /** Public templates are listed in the marketplace; private ones only in the owner's menu. */
  visibility: TemplateVisibility;
  /** Review state; only approved public templates reach the marketplace. */
  status: TemplateStatus;
  /** Average user rating from 1 to 5; 0 when nobody has rated the template yet. */
  rating: number;
  /** Number of users who rated the template. */
  ratingCount: number;
  created_at: string;
};

export type TemplateRatingSummary = {
  /** Average rating rounded to one decimal; 0 without reviews. */
  average: number;
  count: number;
};

type TemplateRow = {
  id: string;
  user_id: string;
  name: string;
  platform: string;
  flow: string;
  visibility: string;
  status: string;
  description: string | null;
  features: string | null;
  created_at: string;
};

/** Stored features are a JSON array of strings; a corrupt value reads as empty. */
function parseStoredFeatures(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as unknown;
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function countFlowCommands(raw: string): number {
  try {
    const flow = JSON.parse(raw) as { commands?: unknown };
    return Array.isArray(flow.commands) ? flow.commands.length : 0;
  } catch {
    return 0;
  }
}

function toSavedTemplate(row: TemplateRow, rating?: TemplateRatingSummary): SavedTemplate {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    description: row.description ?? "",
    features: parseStoredFeatures(row.features),
    commandCount: countFlowCommands(row.flow),
    visibility: row.visibility === "public" ? "public" : "private",
    status: row.status === "pending" || row.status === "rejected" ? row.status : "approved",
    rating: rating?.average ?? 0,
    ratingCount: rating?.count ?? 0,
    created_at: row.created_at,
  };
}

export function listUserTemplates(userId: string): SavedTemplate[] {
  const rows = db
    .prepare("SELECT * FROM bot_templates WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as TemplateRow[];
  const ratings = templateRatingSummaries();
  return rows.map((row) => toSavedTemplate(row, ratings[row.id]));
}

export function countUserTemplates(userId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM bot_templates WHERE user_id = ?")
    .get(userId) as { count: number };
  return row.count;
}

export type TemplateFlowRecord = {
  id: string;
  name: string;
  platform: string;
  description: string;
  features: string[];
  /** Display name of the template author; null when the account is gone. */
  author: string | null;
  flow: unknown;
};

export function getUserTemplate(userId: string, id: string): TemplateFlowRecord | null {
  const row = db
    .prepare(
      `SELECT t.*, COALESCE(NULLIF(u.display_name, ''), u.email) AS author
       FROM bot_templates t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.id = ? AND t.user_id = ?`,
    )
    .get(id, userId) as (TemplateRow & { author: string | null }) | undefined;
  if (!row) return null;
  let flow: unknown = { commands: [], init: [] };
  try {
    flow = JSON.parse(row.flow) as unknown;
  } catch {
    // A corrupted template row behaves like an empty flow.
  }
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    description: row.description ?? "",
    features: parseStoredFeatures(row.features),
    author: row.author,
    flow,
  };
}

export function createUserTemplate(
  userId: string,
  name: string,
  platform: string,
  flow: unknown,
  visibility: TemplateVisibility,
  description = "",
  features: string[] = [],
): SavedTemplate {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  // Public templates always enter moderation; private ones never leave the menu.
  const status: TemplateStatus = visibility === "public" ? "pending" : "approved";
  db.prepare(
    "INSERT INTO bot_templates (id, user_id, name, platform, flow, visibility, status, description, features, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    userId,
    name,
    platform,
    JSON.stringify(flow),
    visibility,
    status,
    description,
    JSON.stringify(features),
    createdAt,
  );
  return toSavedTemplate({
    id,
    user_id: userId,
    name,
    platform,
    flow: JSON.stringify(flow),
    visibility,
    status,
    description,
    features: JSON.stringify(features),
    created_at: createdAt,
  });
}

export type UpdateUserTemplateInput = {
  name: string;
  description: string;
  features?: string[];
  visibility: TemplateVisibility;
};

/**
 * Updates the metadata of a template owned by the user. Public templates
 * (re)enter moderation because their visible content changed; private ones
 * stay approved since they never leave the owner's menu.
 */
export function updateUserTemplate(
  userId: string,
  id: string,
  input: UpdateUserTemplateInput,
): SavedTemplate | null {
  const existing = db
    .prepare("SELECT * FROM bot_templates WHERE id = ? AND user_id = ?")
    .get(id, userId) as TemplateRow | undefined;
  if (!existing) return null;
  const features = input.features ?? parseStoredFeatures(existing.features);
  const status: TemplateStatus = input.visibility === "public" ? "pending" : "approved";
  const featuresJson = JSON.stringify(features);
  db.prepare(
    "UPDATE bot_templates SET name = ?, description = ?, features = ?, visibility = ?, status = ? WHERE id = ? AND user_id = ?",
  ).run(input.name, input.description, featuresJson, input.visibility, status, id, userId);
  return toSavedTemplate(
    {
      ...existing,
      name: input.name,
      description: input.description,
      features: featuresJson,
      visibility: input.visibility,
      status,
    },
    templateRatingSummaries()[id],
  );
}

/** Every approved public template, newest first — the marketplace catalogue. */
export function listPublicTemplates(): SavedTemplate[] {
  const rows = db
    .prepare(
      "SELECT * FROM bot_templates WHERE visibility = 'public' AND status = 'approved' ORDER BY created_at DESC",
    )
    .all() as TemplateRow[];
  const ratings = templateRatingSummaries();
  return rows.map((row) => toSavedTemplate(row, ratings[row.id]));
}

/** An approved public template of any user; null when private, pending or missing. */
export function getPublicTemplate(id: string): TemplateFlowRecord | null {
  const row = db
    .prepare(
      `SELECT t.*, COALESCE(NULLIF(u.display_name, ''), u.email) AS author
       FROM bot_templates t
       LEFT JOIN users u ON u.id = t.user_id
       WHERE t.id = ? AND t.visibility = 'public' AND t.status = 'approved'`,
    )
    .get(id) as (TemplateRow & { author: string | null }) | undefined;
  if (!row) return null;
  let flow: unknown = { commands: [], init: [] };
  try {
    flow = JSON.parse(row.flow) as unknown;
  } catch {
    // A corrupted template row behaves like an empty flow.
  }
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    description: row.description ?? "",
    features: parseStoredFeatures(row.features),
    author: row.author,
    flow,
  };
}

export function deleteUserTemplate(userId: string, id: string): boolean {
  const result = db
    .prepare("DELETE FROM bot_templates WHERE id = ? AND user_id = ?")
    .run(id, userId);
  if (Number(result.changes) === 0) return false;
  db.prepare("DELETE FROM template_reviews WHERE template_id = ?").run(id);
  return true;
}

// ---------------------------------------------------------------------------
// Template ratings and reviews
// ---------------------------------------------------------------------------

export type TemplateReviewItem = {
  /** Display name of the author; empty when the account has no name. */
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
  /** True when the review belongs to the requested reader. */
  mine: boolean;
};

type TemplateReviewRow = {
  user_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
  display_name: string | null;
};

/** Average rating and review count for every reviewed template, keyed by template id. */
export function templateRatingSummaries(): Record<string, TemplateRatingSummary> {
  const rows = db
    .prepare(
      "SELECT template_id, AVG(rating) AS average, COUNT(*) AS count FROM template_reviews GROUP BY template_id",
    )
    .all() as { template_id: string; average: number; count: number }[];
  const out: Record<string, TemplateRatingSummary> = {};
  for (const row of rows) {
    out[row.template_id] = { average: Math.round(row.average * 10) / 10, count: row.count };
  }
  return out;
}

/** Reviews of one template, newest first, with the average and the reader's own flag. */
export function listTemplateReviews(
  templateId: string,
  readerId: string | null = null,
): { average: number; count: number; reviews: TemplateReviewItem[] } {
  const rows = db
    .prepare(
      `SELECT r.user_id, r.rating, r.comment, r.created_at, r.updated_at, u.display_name
       FROM template_reviews r
       LEFT JOIN users u ON u.id = r.user_id
       WHERE r.template_id = ?
       ORDER BY r.updated_at DESC`,
    )
    .all(templateId) as TemplateReviewRow[];
  const reviews = rows.map((row) => ({
    authorName: row.display_name?.trim() ?? "",
    rating: row.rating,
    comment: row.comment ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mine: readerId !== null && row.user_id === readerId,
  }));
  const count = reviews.length;
  const sum = reviews.reduce((total, review) => total + review.rating, 0);
  return {
    average: count === 0 ? 0 : Math.round((sum / count) * 10) / 10,
    count,
    reviews,
  };
}

/** Creates or updates the user's single review of a template. */
export function upsertTemplateReview(
  userId: string,
  templateId: string,
  rating: number,
  comment: string,
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO template_reviews (id, template_id, user_id, rating, comment, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(template_id, user_id) DO UPDATE SET
       rating = excluded.rating,
       comment = excluded.comment,
       updated_at = excluded.updated_at`,
  ).run(randomUUID(), templateId, userId, rating, comment, now, now);
}

/** Removes the user's own review of a template; returns false when there was none. */
export function deleteTemplateReview(userId: string, templateId: string): boolean {
  const result = db
    .prepare("DELETE FROM template_reviews WHERE template_id = ? AND user_id = ?")
    .run(templateId, userId);
  return Number(result.changes) > 0;
}

export type AdminTemplateReviewItem = {
  id: string;
  templateId: string;
  templateName: string | null;
  authorEmail: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
};

type AdminTemplateReviewRow = {
  id: string;
  template_id: string;
  template_name: string | null;
  author_email: string;
  display_name: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
  updated_at: string;
};

/** Every marketplace review, newest first, for administrator moderation. */
export function listTemplateReviewsForAdmin(): AdminTemplateReviewItem[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.template_id, t.name AS template_name, u.email AS author_email,
              u.display_name, r.rating, r.comment, r.created_at, r.updated_at
       FROM template_reviews r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN bot_templates t ON t.id = r.template_id
       ORDER BY r.updated_at DESC`,
    )
    .all() as AdminTemplateReviewRow[];
  return rows.map((row) => ({
    id: row.id,
    templateId: row.template_id,
    templateName: row.template_name,
    authorEmail: row.author_email,
    authorName: row.display_name?.trim() ?? "",
    rating: row.rating,
    comment: row.comment ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/** Removes any review by its id (administrator moderation). */
export function deleteTemplateReviewById(id: string): boolean {
  const result = db.prepare("DELETE FROM template_reviews WHERE id = ?").run(id);
  return Number(result.changes) > 0;
}

// ---------------------------------------------------------------------------
// Template moderation (administrator review)
// ---------------------------------------------------------------------------

export type TemplateReview = SavedTemplate & {
  authorEmail: string;
  /** Handler names and triggers, enough for a reviewer to judge the content. */
  commands: { name: string; trigger: string; description: string }[];
};

function toTemplateReview(row: TemplateRow & { author_email: string }): TemplateReview {
  let commands: TemplateReview["commands"] = [];
  try {
    commands = parseFlow(JSON.parse(row.flow) as unknown).commands.map((command) => ({
      name: command.name,
      trigger: command.trigger,
      description: command.description,
    }));
  } catch {
    // A corrupted flow still shows as a card, just without its commands.
  }
  return { ...toSavedTemplate(row), authorEmail: row.author_email, commands };
}

/** Every submitted public template: pending first, then the reviewed history. */
export function listTemplatesForReview(): TemplateReview[] {
  const rows = db
    .prepare(
      `SELECT t.*, u.email AS author_email
       FROM bot_templates t
       JOIN users u ON u.id = t.user_id
       WHERE t.visibility = 'public'
       ORDER BY CASE t.status WHEN 'pending' THEN 0 ELSE 1 END, t.created_at DESC`,
    )
    .all() as (TemplateRow & { author_email: string })[];
  return rows.map(toTemplateReview);
}

export function countPendingTemplates(): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM bot_templates WHERE visibility = 'public' AND status = 'pending'",
    )
    .get() as { count: number };
  return row.count;
}

/** Approves or rejects one template; returns false when the id does not exist. */
export function setTemplateStatus(id: string, status: TemplateStatus): boolean {
  const result = db
    .prepare("UPDATE bot_templates SET status = ? WHERE id = ? AND visibility = 'public'")
    .run(status, id);
  return Number(result.changes) > 0;
}

// ---------------------------------------------------------------------------
// Co-authors (bot collaborators) and invites
// ---------------------------------------------------------------------------

export type Collaborator = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
};

export type CollaboratorSettings = {
  role: CollaboratorRole;
  permissions: BotPermissions;
};

type CollaboratorSettingsRow = {
  role: string;
  can_host: number;
  can_secrets: number;
  can_invite: number;
  can_data: number;
  can_publish: number;
};

function rowRole(row: { role: string }): CollaboratorRole {
  return parseCollaboratorRole(row.role);
}

function rowPermissions(row: CollaboratorSettingsRow): BotPermissions {
  return {
    host: row.can_host === 1,
    secrets: row.can_secrets === 1,
    invite: row.can_invite === 1,
    data: row.can_data === 1,
    publish: row.can_publish === 1,
  };
}

type CollaboratorRow = CollaboratorSettingsRow & {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
};

export function getCollaboratorSettings(
  botId: string,
  userId: string,
): CollaboratorSettings | null {
  const row = db
    .prepare(
      `SELECT role, can_host, can_secrets, can_invite, can_data, can_publish
       FROM bot_collaborators WHERE bot_id = ? AND user_id = ?`,
    )
    .get(botId, userId) as CollaboratorSettingsRow | undefined;
  return row ? { role: rowRole(row), permissions: rowPermissions(row) } : null;
}

export function addCollaborator(
  botId: string,
  userId: string,
  role: CollaboratorRole = "editor",
  permissions: BotPermissions = NO_PERMISSIONS,
): void {
  // Accepting a viewer invite never grants anything.
  const grants = invitePermissions(role, permissions);
  db.prepare(
    `INSERT INTO bot_collaborators
       (id, bot_id, user_id, created_at, role, can_host, can_secrets, can_invite, can_data, can_publish)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(bot_id, user_id) DO UPDATE SET
       role = excluded.role,
       can_host = excluded.can_host,
       can_secrets = excluded.can_secrets,
       can_invite = excluded.can_invite,
       can_data = excluded.can_data,
       can_publish = excluded.can_publish`,
  ).run(
    randomUUID(),
    botId,
    userId,
    new Date().toISOString(),
    role,
    grants.host ? 1 : 0,
    grants.secrets ? 1 : 0,
    grants.invite ? 1 : 0,
    grants.data ? 1 : 0,
    grants.publish ? 1 : 0,
  );
}

/**
 * Changes an existing collaborator's role and granular permissions. Grants are
 * persisted even for viewers so switching back to editor restores them;
 * effectivePermissions keeps viewers from acting on them.
 */
export function updateCollaboratorSettings(
  botId: string,
  userId: string,
  role: CollaboratorRole,
  permissions: BotPermissions,
): boolean {
  const target = db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as
    { email: string } | undefined;
  const result = db
    .prepare(
      `UPDATE bot_collaborators
       SET role = ?, can_host = ?, can_secrets = ?, can_invite = ?,
           can_data = ?, can_publish = ?
       WHERE bot_id = ? AND user_id = ?`,
    )
    .run(
      role,
      permissions.host ? 1 : 0,
      permissions.secrets ? 1 : 0,
      permissions.invite ? 1 : 0,
      permissions.data ? 1 : 0,
      permissions.publish ? 1 : 0,
      botId,
      userId,
    );
  const actor = currentSessionUser();
  if (Number(result.changes) > 0 && actor) {
    logBotAudit(botId, actor.id, "collaborator_updated", target?.email ?? null);
  }
  return Number(result.changes) > 0;
}

export function removeCollaborator(botId: string, userId: string): void {
  const target = db.prepare("SELECT email FROM users WHERE id = ?").get(userId) as
    { email: string } | undefined;
  const result = db
    .prepare("DELETE FROM bot_collaborators WHERE bot_id = ? AND user_id = ?")
    .run(botId, userId);
  const actor = currentSessionUser();
  if (Number(result.changes) > 0 && actor) {
    logBotAudit(botId, actor.id, "collaborator_removed", target?.email ?? null);
  }
}

export function isCollaborator(botId: string, userId: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM bot_collaborators WHERE bot_id = ? AND user_id = ?")
    .get(botId, userId) as { ok: number } | undefined;
  return !!row;
}

export function listCollaborators(botId: string): Collaborator[] {
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, c.created_at,
              c.role, c.can_host, c.can_secrets, c.can_invite, c.can_data, c.can_publish
       FROM bot_collaborators c
       JOIN users u ON u.id = c.user_id
       WHERE c.bot_id = ?
       ORDER BY c.created_at ASC`,
    )
    .all(botId) as CollaboratorRow[];
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    created_at: row.created_at,
    role: rowRole(row),
    permissions: rowPermissions(row),
  }));
}

export type PendingInvite = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  expires_at: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
};

export function listPendingInvites(botId: string): PendingInvite[] {
  deleteExpiredInvites();
  const rows = db
    .prepare(
      `SELECT i.id, i.email, u.display_name, i.created_at, i.expires_at,
              i.role, i.can_host, i.can_secrets, i.can_invite, i.can_data, i.can_publish
       FROM bot_invites i
       LEFT JOIN users u ON u.email = i.email
       WHERE i.bot_id = ? AND i.accepted_at IS NULL
       ORDER BY i.created_at ASC`,
    )
    .all(botId) as (CollaboratorSettingsRow & {
    id: string;
    email: string;
    display_name: string | null;
    created_at: string;
    expires_at: string | null;
  })[];
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    created_at: row.created_at,
    expires_at: row.expires_at ?? inviteExpiry(row.created_at),
    role: rowRole(row),
    permissions: rowPermissions(row),
  }));
}

/** Cancels a pending invite and deletes the invite mail from the invited user's mailbox. */
export function cancelInvite(botId: string, inviteId: string): boolean {
  const invite = db
    .prepare(
      "SELECT id, token, email FROM bot_invites WHERE id = ? AND bot_id = ? AND accepted_at IS NULL",
    )
    .get(inviteId, botId) as { id: string; token: string; email: string } | undefined;
  if (!invite) return false;
  const actor = currentSessionUser();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM bot_invites WHERE id = ?").run(invite.id);
    const target = db.prepare("SELECT id FROM users WHERE email = ?").get(invite.email) as
      { id: string } | undefined;
    if (target) deleteInviteMails(target.id, invite.token);
    if (actor) logBotAudit(botId, actor.id, "invite_cancelled", invite.email);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return true;
}

/** Deletes this user's invite mails carrying `token`. */
export function deleteInviteMails(userId: string, token: string): void {
  const rows = db
    .prepare("SELECT id, meta FROM mails WHERE user_id = ? AND kind = 'invite'")
    .all(userId) as { id: string; meta: string | null }[];
  for (const row of rows) {
    try {
      const meta = row.meta ? (JSON.parse(row.meta) as { token?: unknown }) : null;
      if (meta && meta.token === token) {
        db.prepare("DELETE FROM mails WHERE id = ?").run(row.id);
      }
    } catch {
      // Ignore unparsable meta payloads.
    }
  }
}

/** Legacy invite lifetime (7 days) used for rows created before expiry was configurable. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60_000;

/** ISO expiry for an invite created at `createdAt`, `ttlDays` from then. */
export function inviteExpiry(createdAt: string, ttlDays = 7): string {
  const created = Date.parse(createdAt);
  const base = Number.isFinite(created) ? created : Date.now();
  return new Date(base + ttlDays * 24 * 60 * 60_000).toISOString();
}

function expiryOfRow(row: { created_at: string; expires_at: string | null }): string {
  if (row.expires_at) return row.expires_at;
  return new Date(Date.parse(row.created_at) + INVITE_TTL_MS).toISOString();
}

/** True when an invite expiry timestamp is in the past (or unparsable). */
export function isInviteExpired(expiresAt: string, now = Date.now()): boolean {
  const expires = Date.parse(expiresAt);
  return !Number.isFinite(expires) || expires <= now;
}

/** True when an unaccepted invite with this token exists but has expired. */
export function isInviteExpiredByToken(token: string): boolean {
  const row = db
    .prepare("SELECT created_at, expires_at, accepted_at FROM bot_invites WHERE token = ?")
    .get(token) as
    { created_at: string; expires_at: string | null; accepted_at: string | null } | undefined;
  return !!row && !row.accepted_at && isInviteExpired(expiryOfRow(row));
}

/** Drops invites that were never accepted and outlived their lifetime (shared by list/create). */
function deleteExpiredInvites(): void {
  const rows = db
    .prepare("SELECT id, created_at, expires_at FROM bot_invites WHERE accepted_at IS NULL")
    .all() as { id: string; created_at: string; expires_at: string | null }[];
  const remove = db.prepare("DELETE FROM bot_invites WHERE id = ?");
  for (const row of rows) {
    if (isInviteExpired(expiryOfRow(row))) remove.run(row.id);
  }
}

export type InvitePreview = {
  token: string;
  bot_id: string;
  botName: string;
  inviterName: string;
  email: string;
  accepted: boolean;
  /** Raw creation timestamp, so callers can apply the TTL check in one place. */
  created_at: string;
  expires_at: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
};

type InviteRow = {
  token: string;
  bot_id: string;
  botName: string;
  inviterName: string;
  email: string;
  accepted_at: string | null;
  created_at: string;
  expires_at: string | null;
  role: string;
  can_host: number;
  can_secrets: number;
  can_invite: number;
  can_data: number;
  can_publish: number;
};

function toInvitePreview(row: InviteRow): InvitePreview {
  return {
    token: row.token,
    bot_id: row.bot_id,
    botName: row.botName,
    inviterName: row.inviterName,
    email: row.email,
    accepted: row.accepted_at !== null,
    created_at: row.created_at,
    expires_at: expiryOfRow(row),
    role: rowRole(row),
    permissions: rowPermissions(row),
  };
}

const INVITE_SELECT = `
  SELECT i.token, i.bot_id, i.email, i.accepted_at, i.created_at, i.expires_at,
         i.role, i.can_host, i.can_secrets, i.can_invite, i.can_data, i.can_publish,
         b.name AS botName,
         COALESCE(NULLIF(u.display_name, ''), u.email) AS inviterName
  FROM bot_invites i
  JOIN bots b ON b.id = i.bot_id
  JOIN users u ON u.id = i.invited_by
`;

export function createInvite(
  botId: string,
  email: string,
  invitedBy: string,
  options: { role: CollaboratorRole; permissions: BotPermissions; ttlDays: number },
): { token: string } {
  deleteExpiredInvites();
  const token = randomBytes(24).toString("hex");
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO bot_invites
       (id, token, bot_id, email, invited_by, created_at, expires_at,
        role, can_host, can_secrets, can_invite, can_data, can_publish)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    token,
    botId,
    email,
    invitedBy,
    createdAt,
    inviteExpiry(createdAt, options.ttlDays),
    options.role,
    options.permissions.host ? 1 : 0,
    options.permissions.secrets ? 1 : 0,
    options.permissions.invite ? 1 : 0,
    options.permissions.data ? 1 : 0,
    options.permissions.publish ? 1 : 0,
  );
  logBotAudit(botId, invitedBy, "collaborator_invited", email);
  return { token };
}

export function findInviteByToken(token: string): InvitePreview | null {
  const row = db.prepare(`${INVITE_SELECT} WHERE i.token = ?`).get(token) as InviteRow | undefined;
  // Unaccepted invites past their expiry are indistinguishable from missing ones.
  if (row && !row.accepted_at && isInviteExpired(expiryOfRow(row))) return null;
  return row ? toInvitePreview(row) : null;
}

export function findPendingInvite(botId: string, email: string): InvitePreview | null {
  const row = db
    .prepare(`${INVITE_SELECT} WHERE i.bot_id = ? AND i.email = ? AND i.accepted_at IS NULL`)
    .get(botId, email) as InviteRow | undefined;
  if (row && isInviteExpired(expiryOfRow(row))) return null;
  return row ? toInvitePreview(row) : null;
}

export function pendingInvitesForEmail(email: string): InvitePreview[] {
  const rows = db
    .prepare(
      `${INVITE_SELECT} WHERE i.email = ? AND i.accepted_at IS NULL ORDER BY i.created_at ASC`,
    )
    .all(email) as InviteRow[];
  return rows.filter((row) => !isInviteExpired(expiryOfRow(row))).map(toInvitePreview);
}

export function acceptInvite(token: string, userId: string): { botId: string } | null {
  const raw = db
    .prepare("SELECT created_at, expires_at, accepted_at FROM bot_invites WHERE token = ?")
    .get(token) as
    { created_at: string; expires_at: string | null; accepted_at: string | null } | undefined;
  if (!raw) return null;
  if (!raw.accepted_at && isInviteExpired(expiryOfRow(raw))) throw appError("inviteExpired");
  const invite = findInviteByToken(token);
  if (!invite) return null;
  if (invite.accepted) return { botId: invite.bot_id };
  db.exec("BEGIN");
  try {
    addCollaborator(invite.bot_id, userId, invite.role, invite.permissions);
    db.prepare(
      "UPDATE bot_invites SET accepted_at = ? WHERE token = ? AND accepted_at IS NULL",
    ).run(new Date().toISOString(), token);
    logBotAudit(invite.bot_id, userId, "invite_accepted", invite.email);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  markInviteMailsRead(userId, token);
  return { botId: invite.bot_id };
}

/** Marks this user's invite mails carrying `token` as read. */
export function markInviteMailsRead(userId: string, token: string): void {
  const rows = db
    .prepare("SELECT id, meta FROM mails WHERE user_id = ? AND kind = 'invite' AND read = 0")
    .all(userId) as { id: string; meta: string | null }[];
  for (const row of rows) {
    try {
      const meta = row.meta ? (JSON.parse(row.meta) as { token?: unknown }) : null;
      if (meta && meta.token === token) {
        db.prepare("UPDATE mails SET read = 1 WHERE id = ?").run(row.id);
      }
    } catch {
      // Ignore unparsable meta payloads.
    }
  }
}

// ---------------------------------------------------------------------------
// Bot chat (team chat, private notes, direct messages)
// ---------------------------------------------------------------------------

export type ChatKind = "team" | "note" | "direct";

export type ChatPartner = {
  id: string;
  email: string;
  display_name: string | null;
};

export type ChatMessage = {
  id: string;
  kind: ChatKind;
  author_id: string;
  author_name: string;
  author_email: string;
  recipient_id: string | null;
  body: string;
  created_at: string;
};

/** Everyone with access to the bot except `userId` (the owner plus collaborators). */
export function listChatPartners(botId: string, userId: string): ChatPartner[] {
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT u.id, u.email, u.display_name
         FROM bots b
         JOIN users u ON u.id = b.user_id
         WHERE b.id = ? AND u.id != ?
         UNION
         SELECT u.id, u.email, u.display_name
         FROM bot_collaborators c
         JOIN users u ON u.id = c.user_id
         WHERE c.bot_id = ? AND u.id != ?
       )
       ORDER BY display_name IS NULL, display_name, email`,
    )
    .all(botId, userId, botId, userId) as ChatPartner[];
  return rows;
}

/** True when `userId` is the owner of the bot or one of its collaborators. */
export function hasBotAccess(botId: string, userId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM bots WHERE id = ? AND user_id = ?
       UNION
       SELECT 1 AS ok FROM bot_collaborators WHERE bot_id = ? AND user_id = ?`,
    )
    .get(botId, userId, botId, userId) as { ok: number } | undefined;
  return !!row;
}

export function listChatMessages(
  botId: string,
  userId: string,
  kind: ChatKind,
  recipientId?: string,
  limit = 200,
): ChatMessage[] {
  const base = `
    SELECT m.id, m.kind, m.author_id, m.recipient_id, m.body, m.created_at,
           COALESCE(NULLIF(u.display_name, ''), u.email) AS author_name,
           u.email AS author_email
    FROM bot_chat_messages m
    JOIN users u ON u.id = m.author_id
  `;
  // Take the newest `limit` rows, then return them oldest-first for the chat feed.
  if (kind === "team") {
    const rows = db
      .prepare(
        `${base} WHERE m.bot_id = ? AND m.kind = 'team'
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
      )
      .all(botId, limit) as ChatMessage[];
    return rows.reverse();
  }
  if (kind === "note") {
    const rows = db
      .prepare(
        `${base} WHERE m.bot_id = ? AND m.kind = 'note' AND m.author_id = ?
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
      )
      .all(botId, userId, limit) as ChatMessage[];
    return rows.reverse();
  }
  const rows = db
    .prepare(
      `${base}
       WHERE m.bot_id = ? AND m.kind = 'direct'
         AND ((m.author_id = ? AND m.recipient_id = ?) OR (m.author_id = ? AND m.recipient_id = ?))
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
    )
    .all(botId, userId, recipientId ?? "", recipientId ?? "", userId, limit) as ChatMessage[];
  return rows.reverse();
}

export function createChatMessage(
  botId: string,
  authorId: string,
  kind: ChatKind,
  recipientId: string | null,
  body: string,
): ChatMessage {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO bot_chat_messages (id, bot_id, author_id, kind, recipient_id, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, botId, authorId, kind, recipientId, body, createdAt);
  const row = db
    .prepare(
      `SELECT m.id, m.kind, m.author_id, m.recipient_id, m.body, m.created_at,
              COALESCE(NULLIF(u.display_name, ''), u.email) AS author_name,
              u.email AS author_email
       FROM bot_chat_messages m JOIN users u ON u.id = m.author_id
       WHERE m.id = ?`,
    )
    .get(id) as ChatMessage;
  return row;
}

export type DeletedChatMessage = {
  id: string;
  bot_id: string;
  kind: ChatKind;
  author_id: string;
  recipient_id: string | null;
};

/** Deletes one chat message authored by `userId`; null when missing or not the author. */
export function deleteChatMessage(userId: string, id: string): DeletedChatMessage | null {
  const row = db
    .prepare("SELECT id, bot_id, kind, author_id, recipient_id FROM bot_chat_messages WHERE id = ?")
    .get(id) as DeletedChatMessage | undefined;
  if (!row || row.author_id !== userId) return null;
  db.prepare("DELETE FROM bot_chat_messages WHERE id = ? AND author_id = ?").run(id, userId);
  return row;
}

/**
 * Client IP for rate-limit buckets. X-Forwarded-For is honoured only when the
 * TRUST_PROXY=1 env var is set (i.e. the app runs behind a trusted reverse
 * proxy such as nginx/Cloudflare that sets/overwrites that header). Behind a
 * direct connection omit TRUST_PROXY so the header cannot be spoofed to evade
 * rate limits; the socket IP is used instead.
 */
export function clientIp(): string {
  return getRequestIP({ xForwardedFor: process.env["TRUST_PROXY"] === "1" }) ?? "unknown";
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
  // Opportunistically drop buckets whose window started over a day ago —
  // otherwise this table grows unbounded under attack.
  db.prepare("DELETE FROM auth_rate_limits WHERE window_start < ?").run(
    Date.now() - 24 * 60 * 60_000,
  );
  const now = Date.now();
  const decision = decide(readRateState(bucket), now);
  if (!decision.blocked) writeRateState(bucket, decision.state);
  return { blocked: decision.blocked, retryAfterMs: decision.retryAfterMs };
}

/** Guard helper: throws a coded user-facing error (the client localizes it) when the bucket is over its rule. */
export function enforceRateLimit(bucket: string, rule: RateLimitRule, code = "rateLimited"): void {
  const result = applyRateLimit(bucket, (state, now) => nextRateDecision(state, now, rule));
  if (result.blocked) {
    const seconds = Math.ceil(result.retryAfterMs / 1000);
    throw appError(code, seconds);
  }
}

// ---------------------------------------------------------------------------
// Bot secrets (API keys, tokens) — encrypted at rest, values never leave the server
// ---------------------------------------------------------------------------

export type BotSecretMeta = {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
};

/** Lists secret metadata for a bot; the encrypted value is deliberately not part of the row. */
export function listBotSecrets(botId: string): BotSecretMeta[] {
  return db
    .prepare(
      "SELECT id, name, created_at, updated_at FROM bot_secrets WHERE bot_id = ? ORDER BY name ASC",
    )
    .all(botId) as BotSecretMeta[];
}

export function countBotSecrets(botId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM bot_secrets WHERE bot_id = ?")
    .get(botId) as {
    count: number;
  };
  return row.count;
}

/** Creates or replaces one secret; the change is recorded in the journal. */
export function upsertBotSecret(botId: string, name: string, value: string): { created: boolean } {
  const exists = db
    .prepare("SELECT 1 AS ok FROM bot_secrets WHERE bot_id = ? AND name = ?")
    .get(botId, name) as { ok: number } | undefined;
  const now = new Date().toISOString();
  const valueEnc = encryptSecret(value);
  if (exists) {
    db.prepare(
      "UPDATE bot_secrets SET value_enc = ?, updated_at = ? WHERE bot_id = ? AND name = ?",
    ).run(valueEnc, now, botId, name);
  } else {
    db.prepare(
      "INSERT INTO bot_secrets (id, bot_id, name, value_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(randomUUID(), botId, name, valueEnc, now, now);
  }
  const actor = currentSessionUser();
  logBotAudit(botId, actor?.id ?? null, "secret_saved", name);
  return { created: !exists };
}

/** Deletes one secret; returns false when no such secret existed. */
export function deleteBotSecret(botId: string, name: string): boolean {
  const result = db
    .prepare("DELETE FROM bot_secrets WHERE bot_id = ? AND name = ?")
    .run(botId, name);
  const deleted = Number(result.changes) > 0;
  if (deleted) {
    const actor = currentSessionUser();
    logBotAudit(botId, actor?.id ?? null, "secret_deleted", name);
  }
  return deleted;
}

/**
 * Decrypts the requested secret values of one bot. Rows that fail to decrypt
 * (corrupt data or a rotated key) are skipped rather than aborting the caller —
 * the caller decides how to treat a missing name.
 */
export function getBotSecretValues(botId: string, names: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  if (names.length === 0) return values;
  const unique = [...new Set(names)];
  const placeholders = unique.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT name, value_enc FROM bot_secrets WHERE bot_id = ? AND name IN (${placeholders})`,
    )
    .all(botId, ...unique) as { name: string; value_enc: string }[];
  for (const row of rows) {
    try {
      values[row.name] = decryptSecret(row.value_enc);
    } catch {
      // Skip undecryptable rows; see the doc comment above.
    }
  }
  return values;
}

// ---------------------------------------------------------------------------
// AI assistant chat (per bot, per user)
// ---------------------------------------------------------------------------

export type AiMessageRole = "user" | "assistant";

export type AiMessage = {
  id: string;
  role: AiMessageRole;
  content: string;
  created_at: string;
};

const AI_HISTORY_LIMIT = 100;

/** The AI conversation of one user with one bot, oldest first (capped). */
export function listAiMessages(
  botId: string,
  userId: string,
  limit = AI_HISTORY_LIMIT,
): AiMessage[] {
  const rows = db
    .prepare(
      `SELECT id, role, content, created_at FROM bot_ai_messages
       WHERE bot_id = ? AND user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(botId, userId, Math.max(1, Math.min(500, Math.floor(limit)))) as AiMessage[];
  return rows.reverse();
}

export function addAiMessage(
  botId: string,
  userId: string,
  role: AiMessageRole,
  content: string,
): AiMessage {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO bot_ai_messages (id, bot_id, user_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, botId, userId, role, content, createdAt);
  return { id, role, content, created_at: createdAt };
}

// ---------------------------------------------------------------------------
// Bot hosting state (one row per bot; the live child process lives in hosting.server)
// ---------------------------------------------------------------------------

export type BotHostingRecord = {
  bot_id: string;
  user_id: string;
  status: HostingStatus;
  pid: number | null;
  started_at: string | null;
  stopped_at: string | null;
  last_error: string | null;
  /** Snapshot being hosted; null/undefined means the live (current) flow. */
  version_id: string | null;
  /** 1 = the user wants this bot running (resume after a server restart). */
  desired_running: number;
  /** Consecutive crash restarts; reset once the bot stayed up long enough. */
  restart_attempts: number;
  /** Delivery mode; Discord always uses the gateway ("polling"). */
  mode: string;
  webhook_secret: string | null;
  webhook_port: number | null;
  /** Lifetime restarts (never reset) for the monitoring view. */
  restarts: number;
  /** 1/0 = last health probe succeeded, null = not checked yet. */
  health_ok: number | null;
  health_checked_at: string | null;
  health_error: string | null;
  updated_at: string;
};

export function getBotHosting(botId: string): BotHostingRecord | null {
  const row = db.prepare("SELECT * FROM bot_hostings WHERE bot_id = ?").get(botId) as
    BotHostingRecord | undefined;
  return row ?? null;
}

/** Every hosting row, used by the startup reconciler. */
export function listBotHostings(): BotHostingRecord[] {
  return db.prepare("SELECT * FROM bot_hostings").all() as BotHostingRecord[];
}

/** Inserts or replaces the hosting row for one bot. */
export function saveBotHosting(record: BotHostingRecord): void {
  db.prepare(
    `INSERT INTO bot_hostings
       (bot_id, user_id, status, pid, started_at, stopped_at, last_error, version_id,
        desired_running, restart_attempts, mode, webhook_secret, webhook_port, restarts,
        health_ok, health_checked_at, health_error, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(bot_id) DO UPDATE SET
       user_id = excluded.user_id,
       status = excluded.status,
       pid = excluded.pid,
       started_at = excluded.started_at,
       stopped_at = excluded.stopped_at,
       last_error = excluded.last_error,
       version_id = excluded.version_id,
       desired_running = excluded.desired_running,
       restart_attempts = excluded.restart_attempts,
       mode = excluded.mode,
       webhook_secret = excluded.webhook_secret,
       webhook_port = excluded.webhook_port,
       restarts = excluded.restarts,
       health_ok = excluded.health_ok,
       health_checked_at = excluded.health_checked_at,
       health_error = excluded.health_error,
       updated_at = excluded.updated_at`,
  ).run(
    record.bot_id,
    record.user_id,
    record.status,
    record.pid,
    record.started_at,
    record.stopped_at,
    record.last_error,
    record.version_id ?? null,
    record.desired_running ?? 0,
    record.restart_attempts ?? 0,
    record.mode ?? "polling",
    record.webhook_secret ?? null,
    record.webhook_port ?? null,
    record.restarts ?? 0,
    record.health_ok ?? null,
    record.health_checked_at ?? null,
    record.health_error ?? null,
    record.updated_at,
  );
  // Every persisted hosting state change feeds the uptime history. Recording
  // here (and not in the process manager) also captures stops and startup
  // reconciliation without touching the manager.
  recordBotHostingSample(record.bot_id, record.status, record.health_ok ?? null);
}

export function deleteBotHosting(botId: string): void {
  db.prepare("DELETE FROM bot_hostings WHERE bot_id = ?").run(botId);
}

// ---------------------------------------------------------------------------
// Hosting status samples (uptime history + status chart)
// ---------------------------------------------------------------------------
export type BotHostingSampleRecord = {
  bot_id: string;
  status: string;
  health_ok: number | null;
  created_at: string;
};

/**
 * Appends a status snapshot unless the newest one has the same state and is
 * younger than `HOSTING_SAMPLE_INTERVAL_MS`. Old snapshots are pruned so the
 * table stays bounded to the retention window. Returns true when inserted.
 */
export function recordBotHostingSample(
  botId: string,
  status: string,
  healthOk: number | null,
  now = Date.now(),
): boolean {
  const last = db
    .prepare(
      `SELECT status, health_ok, created_at FROM bot_hosting_samples
       WHERE bot_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(botId) as { status: string; health_ok: number | null; created_at: string } | undefined;
  if (last) {
    const lastAt = Date.parse(last.created_at);
    const sameState = last.status === status && (last.health_ok ?? null) === (healthOk ?? null);
    if (sameState && Number.isFinite(lastAt) && now - lastAt < HOSTING_SAMPLE_INTERVAL_MS) {
      return false;
    }
  }
  db.prepare(
    `INSERT INTO bot_hosting_samples (bot_id, status, health_ok, created_at)
     VALUES (?, ?, ?, ?)`,
  ).run(botId, status, healthOk, new Date(now).toISOString());
  db.prepare("DELETE FROM bot_hosting_samples WHERE bot_id = ? AND created_at < ?").run(
    botId,
    new Date(now - HOSTING_SAMPLE_RETENTION_MS).toISOString(),
  );
  return true;
}

/** Snapshots of one bot newer than `sinceIso`, oldest first. */
export function listBotHostingSamples(botId: string, sinceIso: string): BotHostingSampleRecord[] {
  return db
    .prepare(
      `SELECT bot_id, status, health_ok, created_at FROM bot_hosting_samples
       WHERE bot_id = ? AND created_at >= ? ORDER BY created_at ASC, id ASC`,
    )
    .all(botId, sinceIso) as BotHostingSampleRecord[];
}

// ---------------------------------------------------------------------------
// Application settings (admin panel; values are validated in app-settings.ts)
// ---------------------------------------------------------------------------

export function getAppSetting(key: string): string | null {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as
    { value: string } | undefined;
  return row?.value ?? null;
}

export function saveAppSetting(key: string, value: string, updatedAt: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, updatedAt);
}

// ---------------------------------------------------------------------------
// Hosting alerts (owner notifications + admin monitoring)
// ---------------------------------------------------------------------------

export type HostingAlertKind =
  "down" | "unhealthy" | "recovered" | "restart_gave_up" | "resource_limit";

export type HostingAlertRecord = {
  id: string;
  bot_id: string;
  user_id: string;
  kind: HostingAlertKind;
  severity: "info" | "warning" | "error";
  message: string;
  created_at: string;
};

const HOSTING_ALERTS_PER_BOT = 100;

/** Records one alert and keeps only the newest 100 per bot. */
export function addBotHostingAlert(input: {
  botId: string;
  userId: string;
  kind: HostingAlertKind;
  severity: "info" | "warning" | "error";
  message: string;
}): void {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO bot_hosting_alerts (id, bot_id, user_id, kind, severity, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.botId,
    input.userId,
    input.kind,
    input.severity,
    input.message.slice(0, 4000),
    createdAt,
  );
  // Trim by rowid, not by created_at: alerts raised in the same millisecond share a
  // timestamp, so a created_at threshold keeps the whole burst and the table grows.
  // rowid is the insertion order, so tied timestamps still drop the oldest first.
  db.prepare(
    `DELETE FROM bot_hosting_alerts
     WHERE bot_id = ? AND id NOT IN (
       SELECT id FROM bot_hosting_alerts WHERE bot_id = ?
       ORDER BY created_at DESC, rowid DESC LIMIT ?
     )`,
  ).run(input.botId, input.botId, HOSTING_ALERTS_PER_BOT);
}

/** Newest alerts of one bot, oldest first for display. */
export function listBotHostingAlerts(botId: string, limit = 20): HostingAlertRecord[] {
  const rows = db
    .prepare(
      `SELECT * FROM bot_hosting_alerts WHERE bot_id = ?
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(botId, Math.max(1, Math.min(200, Math.floor(limit)))) as HostingAlertRecord[];
  return rows.reverse();
}

/** Newest alerts across every bot, for the admin monitoring view. */
export function listRecentHostingAlerts(limit = 50): (HostingAlertRecord & {
  bot_name: string;
  user_email: string;
})[] {
  return db
    .prepare(
      `SELECT a.*, b.name AS bot_name, u.email AS user_email
       FROM bot_hosting_alerts a
       LEFT JOIN bots b ON b.id = a.bot_id
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC, a.rowid DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(500, Math.floor(limit)))) as (HostingAlertRecord & {
    bot_name: string;
    user_email: string;
  })[];
}

/** Hosting rows plus names/emails and log volume, for the admin monitoring view. */
export function listBotHostingOverview(): (Omit<BotHostingRecord, "webhook_secret"> & {
  bot_name: string;
  user_email: string;
  log_rows: number;
})[] {
  return db
    .prepare(
      `SELECT h.bot_id, h.user_id, h.status, h.pid, h.started_at, h.stopped_at, h.last_error,
              h.version_id, h.desired_running, h.restart_attempts, h.mode, h.webhook_port,
              h.restarts, h.health_ok, h.health_checked_at, h.health_error, h.updated_at,
              b.name AS bot_name, u.email AS user_email,
              (SELECT COUNT(*) FROM bot_hosting_logs l WHERE l.bot_id = h.bot_id) AS log_rows
       FROM bot_hostings h
       LEFT JOIN bots b ON b.id = h.bot_id
       LEFT JOIN users u ON u.id = h.user_id
       ORDER BY h.updated_at DESC`,
    )
    .all() as (Omit<BotHostingRecord, "webhook_secret"> & {
    bot_name: string;
    user_email: string;
    log_rows: number;
  })[];
}

// ---------------------------------------------------------------------------
// Bot hosting logs (line rows, tailed and pruned per bot)
// ---------------------------------------------------------------------------

/** Rows kept per bot; older lines are pruned after each flush. */
export const HOSTING_LOG_KEEP_ROWS = 2000;

/** Appends one run's output lines. Best-effort callers swallow failures. */
export function appendBotHostingLogs(botId: string, runId: string, lines: string[]): void {
  if (lines.length === 0) return;
  const now = new Date().toISOString();
  const insert = db.prepare(
    "INSERT INTO bot_hosting_logs (bot_id, run_id, created_at, line) VALUES (?, ?, ?, ?)",
  );
  db.exec("BEGIN");
  try {
    for (const line of lines) insert.run(botId, runId, now, line.slice(0, 4000));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Deletes all but the newest `keep` rows of one bot. */
export function pruneBotHostingLogs(botId: string, keep = HOSTING_LOG_KEEP_ROWS): void {
  db.prepare(
    `DELETE FROM bot_hosting_logs
     WHERE bot_id = ? AND id < (
       SELECT id FROM bot_hosting_logs WHERE bot_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?
     )`,
  ).run(botId, botId, Math.max(0, keep - 1));
}

/** Newest log lines joined into one string, capped at `maxChars` from the end. */
export function readBotHostingLogTail(botId: string, maxChars: number): string {
  const rows = db
    .prepare(
      `SELECT line FROM bot_hosting_logs
       WHERE bot_id = ? ORDER BY id DESC LIMIT 400`,
    )
    .all(botId) as { line: string }[];
  const lines: string[] = [];
  let total = 0;
  for (const row of rows) {
    total += row.line.length + 1;
    lines.push(row.line);
    if (total >= maxChars) break;
  }
  return lines.reverse().join("\n").slice(-maxChars);
}

export function deleteBotHostingLogs(botId: string): void {
  db.prepare("DELETE FROM bot_hosting_logs WHERE bot_id = ?").run(botId);
}

// ---------------------------------------------------------------------------
// Uploaded media files (bytes live in data/media/<bot_id>/, see media.server)
// ---------------------------------------------------------------------------

export type BotMediaRow = {
  id: string;
  bot_id: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
  ext: string;
  created_at: string;
};

export type NewBotMedia = {
  id: string;
  botId: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
  ext: string;
  createdAt: string;
};

export function insertBotMedia(media: NewBotMedia): void {
  db.prepare(
    `INSERT INTO bot_media (id, bot_id, kind, name, mime, size, ext, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    media.id,
    media.botId,
    media.kind,
    media.name,
    media.mime,
    media.size,
    media.ext,
    media.createdAt,
  );
}

export function getBotMediaRow(botId: string, id: string): BotMediaRow | undefined {
  return db.prepare("SELECT * FROM bot_media WHERE bot_id = ? AND id = ?").get(botId, id) as
    BotMediaRow | undefined;
}

export function listBotMediaRows(botId: string): BotMediaRow[] {
  return db
    .prepare("SELECT * FROM bot_media WHERE bot_id = ? ORDER BY created_at ASC, id ASC")
    .all(botId) as BotMediaRow[];
}

export function deleteBotMediaRow(botId: string, id: string): void {
  db.prepare("DELETE FROM bot_media WHERE bot_id = ? AND id = ?").run(botId, id);
}

// ---------------------------------------------------------------------------
// Bot analytics events (all-time counters for the editor panel)
// ---------------------------------------------------------------------------

/** Stores one parsed analytics event; `at` lets tests seed backdated rows. */
export function recordBotAnalyticsEvent(
  botId: string,
  event: BotAnalyticsEventInput,
  at: string = new Date().toISOString(),
): void {
  db.prepare(
    `INSERT INTO bot_analytics_events (id, bot_id, kind, user_id, command, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(randomUUID(), botId, event.kind, event.userId, event.command, at);
}

type AnalyticsDayRow = { day: string; count: number };

/**
 * Summary of one bot's analytics events for the last `days` UTC days (today
 * included), with zero-filled daily buckets for the activity chart. First and
 * last event timestamps stay all-time.
 */
export function getBotAnalyticsSummary(
  botId: string,
  days: BotAnalyticsPeriod = 7,
): BotAnalyticsSummary {
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(kind = 'message'), 0) AS messages,
              COALESCE(SUM(kind = 'command'), 0) AS commands,
              COALESCE(SUM(kind = 'callback'), 0) AS callbacks,
              COUNT(DISTINCT user_id) AS users
       FROM bot_analytics_events
       WHERE bot_id = ? AND substr(created_at, 1, 10) >= ?`,
    )
    .get(botId, since) as {
    total: number;
    messages: number;
    commands: number;
    callbacks: number;
    users: number;
  };
  const bounds = db
    .prepare(
      `SELECT MIN(created_at) AS first_at, MAX(created_at) AS last_at
       FROM bot_analytics_events WHERE bot_id = ?`,
    )
    .get(botId) as { first_at: string | null; last_at: string | null };
  const topCommands = db
    .prepare(
      `SELECT kind, command, COUNT(*) AS count
       FROM bot_analytics_events
       WHERE bot_id = ? AND command IS NOT NULL AND command != ''
         AND substr(created_at, 1, 10) >= ?
       GROUP BY kind, command
       ORDER BY count DESC, kind ASC, command ASC
       LIMIT 5`,
    )
    .all(botId, since) as { kind: BotAnalyticsKind; command: string; count: number }[];
  const dayRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count
       FROM bot_analytics_events
       WHERE bot_id = ? AND substr(created_at, 1, 10) >= ?
       GROUP BY day
       ORDER BY day ASC`,
    )
    .all(botId, since) as AnalyticsDayRow[];
  const byDay = new Map(dayRows.map((row) => [row.day, row.count]));
  const daily: BotAnalyticsDaily[] = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    daily.push({ date, count: byDay.get(date) ?? 0 });
  }
  return {
    totalEvents: totals.total,
    totalMessages: totals.messages,
    totalUsers: totals.users,
    totalCommands: totals.commands,
    totalCallbacks: totals.callbacks,
    topCommands,
    daily,
    firstEventAt: bounds.first_at,
    lastEventAt: bounds.last_at,
  };
}
