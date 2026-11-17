import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

export type SessionUser = {
  id: string;
  email: string;
  display_name: string | null;
  locale: string | null;
};

/** One active login shown on the sessions page. */
export type SessionInfo = {
  id: string;
  created_at: string;
  expires_at: string;
  ip: string | null;
  user_agent: string | null;
  last_seen: string | null;
  current: boolean;
};

type SignUpInput = { email: string; password: string; name: string };
type SignInInput = { email: string; password: string };

function parseSignUp(input: unknown): SignUpInput {
  const i = input as Partial<SignUpInput> | null;
  const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
  const password = typeof i?.password === "string" ? i.password : "";
  const name = typeof i?.name === "string" ? i.name.trim() : "";
  if (!email.includes("@")) throw appError("invalidEmail");
  if (password.length < 6) throw appError("passwordTooShort");
  return { email, password, name };
}

function parseSignIn(input: unknown): SignInInput {
  const i = input as Partial<SignInInput> | null;
  const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
  const password = typeof i?.password === "string" ? i.password : "";
  if (!email.includes("@")) throw appError("invalidEmail");
  if (!password) throw appError("passwordRequired");
  return { email, password };
}

function requireUser(user: SessionUser | null): SessionUser {
  if (!user) throw appError("unauthorized");
  return user;
}

export const signUp = createServerFn({ method: "POST" })
  .validator(parseSignUp)
  .handler(async ({ data }): Promise<SessionUser> => {
    const db = await import("./db.server");
    const { SIGNUP_IP_LIMIT } = await import("./auth-rate");
    // Count every signup attempt (success or not) so open-registration spam dies here.
    db.enforceRateLimit(`signup:ip:${db.clientIp()}`, SIGNUP_IP_LIMIT);
    if (db.findUserByEmail(data.email)) throw appError("emailTaken");
    const user = db.createUser(data.email, data.password, data.name || null);
    const { userContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(userContentLocale(db.getUserLocale(user.id)));
    // Best-effort: deliver pending bot invitations for this email. Never fail signup.
    try {
      const pending = db.pendingInvitesForEmail(user.email);
      for (const invite of pending) {
        db.createMail(
          user.id,
          mails.inviteSubject,
          mails.inviteBody(invite.inviterName, invite.botName),
          "invite",
          JSON.stringify({ token: invite.token, botName: invite.botName }),
        );
      }
    } catch (err) {
      console.error("Failed to deliver pending bot invites on signup", err);
    }
    db.createMail(user.id, mails.welcomeSubject, mails.welcomeBody(data.name || null), "welcome");
    db.setSessionCookie(db.createSession(user.id));
    return user;
  });

export const signIn = createServerFn({ method: "POST" })
  .validator(parseSignIn)
  .handler(async ({ data }): Promise<SessionUser> => {
    const db = await import("./db.server");
    const { LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT } = await import("./auth-rate");
    const ip = db.clientIp();
    // Check both buckets first so a blocked account/IP never reaches password verify.
    db.enforceRateLimit(`login:ip:${ip}`, LOGIN_IP_LIMIT);
    db.enforceRateLimit(`login:email:${data.email}`, LOGIN_EMAIL_LIMIT);
    const user = db.findUserByEmail(data.email);
    if (!user || !db.verifyPassword(data.password, user.password_hash))
      throw appError("invalidCredentials");
    // Successful login resets the account (and IP) counters.
    db.clearRateLimit(`login:email:${data.email}`);
    db.clearRateLimit(`login:ip:${ip}`);
    db.setSessionCookie(db.createSession(user.id));
    return {
      id: user.id,
      email: user.email,
      display_name: user.display_name,
      locale: user.locale ?? null,
    };
  });

export const signOut = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    db.destroyCurrentSession();
    return { ok: true };
  },
);

export const getSessionUser = createServerFn({ method: "POST" }).handler(
  async (): Promise<SessionUser | null> => {
    const db = await import("./db.server");
    return db.currentSessionUser();
  },
);

/** Active logins of the current user. */
export const listSessions = createServerFn({ method: "POST" }).handler(
  async (): Promise<SessionInfo[]> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    return db.listUserSessions(user.id);
  },
);

/** Ends one of the current user's sessions (a revoked current session logs out this device). */
export const revokeSession = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string } => {
    const id =
      typeof (input as { id?: unknown } | null)?.id === "string"
        ? (input as { id: string }).id.trim()
        : "";
    if (!/^[0-9a-f]{64}$/.test(id)) throw appError("invalidSession");
    return { id };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    const ok = db.revokeSession(user.id, data.id);
    if (!ok) throw appError("sessionEnded");
    return { ok: true };
  });

/** Ends all sessions of the current user — «выйти везде». */
export const signOutEverywhere = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true; count: number }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    return { ok: true, count: db.destroyAllSessions(user.id) };
  },
);

export const updatePassword = createServerFn({ method: "POST" })
  .validator((input: unknown): { password: string } => {
    const password =
      typeof (input as { password?: unknown } | null)?.password === "string"
        ? (input as { password: string }).password
        : "";
    if (password.length < 6) throw appError("passwordTooShort");
    return { password };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    const { userContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(userContentLocale(db.getUserLocale(user.id)));
    db.updateUserPassword(user.id, data.password);
    db.createMail(
      user.id,
      mails.passwordChangedSubject,
      mails.passwordChangedBody,
      "password_changed",
    );
    return { ok: true };
  });

export const updateDisplayName = createServerFn({ method: "POST" })
  .validator((input: unknown): { name: string } => {
    const name =
      typeof (input as { name?: unknown } | null)?.name === "string"
        ? (input as { name: string }).name.trim()
        : "";
    return { name };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    db.updateUserName(user.id, data.name || null);
    return { ok: true };
  });

export const updateLocale = createServerFn({ method: "POST" })
  .validator((input: unknown): { locale: string } => {
    const locale =
      typeof (input as { locale?: unknown } | null)?.locale === "string"
        ? (input as { locale: string }).locale.trim().toLowerCase()
        : "";
    if (!["ru", "en", "de", "es", "uk"].includes(locale)) {
      throw appError("invalidLocale");
    }
    return { locale };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    db.updateUserLocale(user.id, data.locale);
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Password reset and account deletion
// ---------------------------------------------------------------------------

const RESET_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

function parseEmail(input: unknown): { email: string } {
  const email =
    typeof (input as { email?: unknown } | null)?.email === "string"
      ? (input as { email: string }).email.trim().toLowerCase()
      : "";
  if (!email.includes("@")) throw appError("invalidEmail");
  return { email };
}

function parseResetToken(input: unknown): { token: string } {
  const token =
    typeof (input as { token?: unknown } | null)?.token === "string"
      ? (input as { token: string }).token.trim()
      : "";
  if (!RESET_TOKEN_PATTERN.test(token)) throw appError("invalidResetLink");
  return { token };
}

/**
 * Starts a password reset. There is no mail transport yet (see ideas.md), so the
 * token is returned to the caller and the UI shows the link instead of sending
 * it. Unknown emails get `token: null` and no mail, so the form stays neutral.
 */
export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator(parseEmail)
  .handler(async ({ data }): Promise<{ ok: true; token: string | null }> => {
    const db = await import("./db.server");
    const { RESET_EMAIL_LIMIT, RESET_IP_LIMIT } = await import("./auth-rate");
    db.enforceRateLimit(`reset:ip:${db.clientIp()}`, RESET_IP_LIMIT);
    db.enforceRateLimit(`reset:email:${data.email}`, RESET_EMAIL_LIMIT);
    const user = db.findUserByEmail(data.email);
    if (!user) return { ok: true, token: null };
    const { userContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(userContentLocale(db.getUserLocale(user.id)));
    const { token } = db.createPasswordReset(user.id);
    db.createMail(
      user.id,
      mails.passwordResetRequestedSubject,
      mails.passwordResetRequestedBody,
      "password_reset",
    );
    return { ok: true, token };
  });

/** Reports whether a reset link is still usable, so the page can explain itself. */
export const checkPasswordReset = createServerFn({ method: "POST" })
  .validator(parseResetToken)
  .handler(async ({ data }): Promise<{ valid: boolean }> => {
    const db = await import("./db.server");
    return { valid: db.findActivePasswordReset(data.token) !== null };
  });

/** Sets a new password from a reset link and signs the account out everywhere. */
export const resetPassword = createServerFn({ method: "POST" })
  .validator((input: unknown): { token: string; password: string } => {
    const { token } = parseResetToken(input);
    const password =
      typeof (input as { password?: unknown } | null)?.password === "string"
        ? (input as { password: string }).password
        : "";
    if (password.length < 6) throw appError("passwordTooShort");
    return { token, password };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const userId = db.consumePasswordReset(data.token, data.password);
    if (!userId) throw appError("resetLinkInvalid");
    const { userContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(userContentLocale(db.getUserLocale(userId)));
    db.createMail(
      userId,
      mails.passwordChangedSubject,
      mails.passwordResetDoneBody,
      "password_changed",
    );
    return { ok: true };
  });

/** Irreversibly deletes the current account after confirming its password. */
export const deleteAccount = createServerFn({ method: "POST" })
  .validator((input: unknown): { password: string } => {
    const password =
      typeof (input as { password?: unknown } | null)?.password === "string"
        ? (input as { password: string }).password
        : "";
    if (!password) throw appError("passwordRequired");
    return { password };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    if (!db.verifyUserPassword(user.id, data.password)) throw appError("wrongPassword");
    db.deleteUserAccount(user.id);
    return { ok: true };
  });
