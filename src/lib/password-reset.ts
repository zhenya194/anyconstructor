// Password-reset token rules — pure helpers shared by the server layer and tests.

/** A reset link stays valid for one hour after it was requested. */
export const PASSWORD_RESET_TTL_MS = 60 * 60_000;

export type ResetTokenState = {
  expires_at: string;
  used_at: string | null;
};

/** True when the token is neither consumed nor expired. */
export function isResetTokenActive(state: ResetTokenState, now = Date.now()): boolean {
  if (state.used_at) return false;
  const expires = Date.parse(state.expires_at);
  return Number.isFinite(expires) && expires > now;
}
