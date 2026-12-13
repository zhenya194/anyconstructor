/**
 * Per-user limits configured in `.env`. There is no paid plan: the deployment
 * owner sets the same allowance for every account.
 *
 *   MAX_BOTS_PER_USER         - bots one account may own (default 20)
 *   MAX_HOSTED_BOTS_PER_USER  - bots one account may host at once (default 1,
 *                               0 = unlimited)
 *
 * Values are read on every call, so a change takes effect after a restart.
 * Invalid or out-of-range values fall back to the defaults instead of throwing.
 */
import {
  DEFAULT_BOT_QUOTA,
  DEFAULT_HOSTED_BOT_QUOTA,
  MAX_BOT_QUOTA,
  MAX_HOSTED_BOT_QUOTA,
} from "./user-admin";

export const MAX_BOTS_ENV = "MAX_BOTS_PER_USER";
export const MAX_HOSTED_BOTS_ENV = "MAX_HOSTED_BOTS_PER_USER";

/** Parses a non-negative integer env value; junk and negatives give the fallback. */
function limitFromEnv(name: string, fallback: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(max, Math.floor(parsed));
}

/** Bot allowance for an account without an admin override. */
export function defaultBotQuota(): number {
  return limitFromEnv(MAX_BOTS_ENV, DEFAULT_BOT_QUOTA, MAX_BOT_QUOTA);
}

/** Hosted-bot allowance per account; 0 means unlimited. */
export function maxHostedBotsPerUser(): number {
  return limitFromEnv(MAX_HOSTED_BOTS_ENV, DEFAULT_HOSTED_BOT_QUOTA, MAX_HOSTED_BOT_QUOTA);
}
