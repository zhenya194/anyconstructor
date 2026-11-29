// Pure rate-limit window math — no I/O, safe to unit-test anywhere.
// Persistence lives in db.server.ts (SQLite table auth_rate_limits).

export type RateLimitRule = {
  /** Max attempts allowed inside one window (inclusive). */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateState = {
  attempts: number;
  /** Epoch ms when the current window started. */
  windowStart: number;
};

export type RateDecision = {
  /** State to persist after this attempt (unchanged when blocked). */
  state: RateState;
  blocked: boolean;
  /** How long until the window resets (0 when not blocked). */
  retryAfterMs: number;
};

/** Failed sign-ins from one IP. Generous vs. email: NAT/shared IPs must not lock out everyone. 15-minute window. */
export const LOGIN_IP_LIMIT: RateLimitRule = { max: 15, windowMs: 15 * 60_000 };

/** Failed sign-ins for one account — the actual brute-force guard. 15-minute window. */
export const LOGIN_EMAIL_LIMIT: RateLimitRule = { max: 5, windowMs: 15 * 60_000 };

/** Password changes and account deletion for one account. 15-minute window. */
export const PASSWORD_CHANGE_LIMIT: RateLimitRule = { max: 5, windowMs: 15 * 60_000 };

/** Sign-ups from one IP — blocks mass account creation. */
export const SIGNUP_IP_LIMIT: RateLimitRule = { max: 5, windowMs: 60 * 60_000 };

/** Password-reset requests from one IP — stops mail spam and token probing. */
export const RESET_IP_LIMIT: RateLimitRule = { max: 5, windowMs: 60 * 60_000 };

/** Password-reset requests for one account. */
export const RESET_EMAIL_LIMIT: RateLimitRule = { max: 3, windowMs: 60 * 60_000 };

/** Email-code confirmations from one IP — protects the 6-character code space. */
export const VERIFY_IP_LIMIT: RateLimitRule = { max: 20, windowMs: 15 * 60_000 };

/** "Resend code" requests from one IP. */
export const RESEND_IP_LIMIT: RateLimitRule = { max: 10, windowMs: 60 * 60_000 };

/** Server-side http_request proxy calls per user (the sandbox routes secret-bearing requests here). */
export const HTTP_PROXY_USER_LIMIT: RateLimitRule = { max: 60, windowMs: 60_000 };

/** Chat messages per user — stops one collaborator flooding the message table. */
export const CHAT_USER_LIMIT: RateLimitRule = { max: 30, windowMs: 60_000 };

/** AI assistant messages per user — every call spends the server's model credits. */
export const AI_USER_LIMIT: RateLimitRule = { max: 20, windowMs: 60_000 };

/** Hosting (re)starts per user — protects the server from process-spawn spam. */
export const HOSTING_START_LIMIT: RateLimitRule = { max: 10, windowMs: 10 * 60_000 };

/**
 * Advance the counter for one attempt.
 * - Expired/missing window → start a fresh window at 1.
 * - Under the cap → increment.
 * - At/over the cap → block without incrementing (so the lock lasts a full window).
 */
export function nextRateDecision(
  state: RateState | undefined,
  now: number,
  rule: RateLimitRule,
): RateDecision {
  if (!state || now - state.windowStart >= rule.windowMs) {
    return { state: { attempts: 1, windowStart: now }, blocked: false, retryAfterMs: 0 };
  }
  if (state.attempts >= rule.max) {
    return {
      state,
      blocked: true,
      retryAfterMs: Math.max(0, state.windowStart + rule.windowMs - now),
    };
  }
  return {
    state: { attempts: state.attempts + 1, windowStart: state.windowStart },
    blocked: false,
    retryAfterMs: 0,
  };
}
