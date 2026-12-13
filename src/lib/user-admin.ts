/**
 * Shared model for the administrator user directory: account status, bot
 * quotas and the search/paging helpers used by both the SQLite layer and the
 * admin UI. Pure module, safe to import on the client.
 */
import { appError } from "./errors";

/**
 * Bot allowance for an account without an explicit override. The deployment can
 * change it with MAX_BOTS_PER_USER in `.env` (see user-limits.server.ts).
 */
export const DEFAULT_BOT_QUOTA = 20;
/** Hard ceiling for an administrator-set bot allowance. */
export const MAX_BOT_QUOTA = 1_000;
/**
 * Hosted-bot allowance for an account. MAX_HOSTED_BOTS_PER_USER in `.env`
 * overrides it; 0 means no limit.
 */
export const DEFAULT_HOSTED_BOT_QUOTA = 1;
/** Hard ceiling for the environment-configured hosted-bot allowance. */
export const MAX_HOSTED_BOT_QUOTA = 100;
/** Users shown per page in the admin directory. */
export const ADMIN_USERS_PAGE_SIZE = 25;

export type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  locale: string | null;
  createdAt: string;
  isAdmin: boolean;
  isBanned: boolean;
  banReason: string | null;
  bannedAt: string | null;
  /** Explicit allowance; null means DEFAULT_BOT_QUOTA. */
  botQuota: number | null;
  ownedBots: number;
  sharedBots: number;
  hostedBots: number;
  templates: number;
};

export type AdminUserBot = {
  id: string;
  name: string;
  platform: string;
  isActive: boolean;
  createdAt: string;
  hostingStatus: string | null;
  desiredRunning: boolean;
};

export type AdminUserDetail = AdminUser & { bots: AdminUserBot[] };

export type AdminUserList = {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
  /** Effective default allowance from `.env`, shown in the panel hints. */
  defaultBotQuota: number;
  /** Effective hosted-bot allowance from `.env`; 0 means unlimited. */
  maxHostedBots: number;
};

/** The allowance that actually applies to an account. */
export function effectiveBotQuota(
  quota: number | null | undefined,
  fallback: number = DEFAULT_BOT_QUOTA,
): number {
  return typeof quota === "number" && Number.isFinite(quota) ? quota : fallback;
}

/** Throws a localized error once the account owns `limit` bots. */
export function assertBotQuota(
  ownedBots: number,
  quota: number | null | undefined,
  fallback: number = DEFAULT_BOT_QUOTA,
): void {
  const limit = effectiveBotQuota(quota, fallback);
  if (ownedBots >= limit) throw appError("botQuotaExceeded", limit);
}

/** Throws a localized error when the account already hosts `limit` bots. */
export function assertHostedBotQuota(
  hostedBots: number,
  limit: number = DEFAULT_HOSTED_BOT_QUOTA,
): void {
  if (limit > 0 && hostedBots >= limit) throw appError("hostingLimitExceeded", limit);
}

/** Trims a user-search query and keeps it to a sane length. */
export function normalizeUserSearch(input: unknown): string {
  return typeof input === "string" ? input.trim().slice(0, 120) : "";
}

/** Page index from arbitrary input; negative/junk values become page 0. */
export function normalizeAdminUsersPage(input: unknown): number {
  const page = typeof input === "number" ? input : Number(input);
  if (!Number.isFinite(page) || page < 0) return 0;
  return Math.min(100_000, Math.floor(page));
}

/**
 * LIKE pattern for an email/name search. `%` and `_` from the query are escaped
 * so a search for "50%" does not turn into a wildcard.
 */
export function userSearchPattern(search: string): string {
  const escaped = search.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`);
  return `%${escaped}%`;
}
