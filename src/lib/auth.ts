import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { createLogger } from "./logger";

const log = createLogger({ component: "auth" });

export type SessionUser = {
  id: string;
  email: string;
  display_name: string | null;
  locale: string | null;
  /** The built-in administrator account seeded from ADMIN_EMAIL/ADMIN_PASSWORD. */
  is_admin: boolean;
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

/**
 * Result of a successful password check: the session is only created after the
 * 6-character code from the email is confirmed.
 */
export type AuthChallenge = {
  requiresVerification: true;
  email: string;
  /** Unguessable id of the pending challenge; the client sends it back with the code. */
  challengeId: string;
  /** Development only: the code itself when no SMTP transport is configured. */
  devCode: string | null;
};

type SignUpInput = { email: string; password: string; name: string; agree: true };
type SignInInput = { email: string; password: string };

const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 80;

function parseSignUp(input: unknown): SignUpInput {
  const i = input as Partial<SignUpInput> | null;
  const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
  const password = typeof i?.password === "string" ? i.password : "";
  const name = typeof i?.name === "string" ? i.name.trim() : "";
  // Consent to the Terms of Use and Privacy Policy is mandatory at signup.
  if (i?.agree !== true) throw appError("consentRequired");
  if (!email.includes("@")) throw appError("invalidEmail");
  if (email.length > MAX_EMAIL_LENGTH) throw appError("invalidEmail");
  if (password.length < 6) throw appError("passwordTooShort");
  if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
  if (name.length > MAX_NAME_LENGTH) throw appError("displayNameTooLong");
  return { email, password, name, agree: true };
}

function parseSignIn(input: unknown): SignInInput {
  const i = input as Partial<SignInInput> | null;
  const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
  const password = typeof i?.password === "string" ? i.password : "";
  if (!email.includes("@")) throw appError("invalidEmail");
  if (email.length > MAX_EMAIL_LENGTH) throw appError("invalidEmail");
  if (!password) throw appError("passwordRequired");
  if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
  return { email, password };
}

function requireUser(user: SessionUser | null): SessionUser {
  if (!user) throw appError("unauthorized");
  return user;
}

/**
 * Sends the confirmation code and returns it only when the app runs in
 * development without SMTP (so local sign-in is testable). In production a
 * missing/failing transport is a hard error — the code must never reach the
 * caller.
 */
async function deliverConfirmationCode(
  email: string,
  code: string,
  locale: string | null,
): Promise<string | null> {
  const { EMAIL_CODE_TTL_MS } = await import("./verification-code");
  const { isEmailConfigured, sendEmail } = await import("./email.server");
  const { userContentLocale } = await import("./server-locale.server");
  const { mailStrings } = await import("./i18n/server-mail");
  const mails = mailStrings(userContentLocale(locale));
  const configured = isEmailConfigured();
  const delivered = configured
    ? await sendEmail({
        to: email,
        subject: mails.verificationCodeSubject,
        text: mails.verificationCodeBody(code, Math.round(EMAIL_CODE_TTL_MS / 60_000)),
      })
    : false;
  if (!delivered && (configured || process.env["NODE_ENV"] === "production")) {
    throw appError(configured ? "emailDeliveryFailed" : "emailNotConfigured");
  }
  return delivered ? null : code;
}

/**
 * Sends the email-change code to the NEW address. Returns the code only in
 * development without SMTP, mirroring `deliverConfirmationCode`.
 */
async function deliverEmailChangeCode(
  email: string,
  code: string,
  locale: string | null,
): Promise<string | null> {
  const { EMAIL_CODE_TTL_MS } = await import("./verification-code");
  const { isEmailConfigured, sendEmail } = await import("./email.server");
  const { userContentLocale } = await import("./server-locale.server");
  const { mailStrings } = await import("./i18n/server-mail");
  const mails = mailStrings(userContentLocale(locale));
  const configured = isEmailConfigured();
  const delivered = configured
    ? await sendEmail({
        to: email,
        subject: mails.emailChangeCodeSubject,
        text: mails.emailChangeCodeBody(code, Math.round(EMAIL_CODE_TTL_MS / 60_000)),
      })
    : false;
  if (!delivered && (configured || process.env["NODE_ENV"] === "production")) {
    throw appError(configured ? "emailDeliveryFailed" : "emailNotConfigured");
  }
  return delivered ? null : code;
}

/**
 * Best-effort copy of an account notification to the real mailbox. The in-app
 * mail is already stored; a missing or failing SMTP transport must never fail
 * the action the user asked for.
 */
async function sendAccountEmail(
  to: string,
  subject: string,
  text: string,
  context: string,
): Promise<void> {
  try {
    const { sendEmail } = await import("./email.server");
    await sendEmail({ to, subject, text });
  } catch (err) {
    log.error(`Failed to send ${context} email`, { err });
  }
}

/** Creates a pending challenge, mails the code and returns the client payload. */
async function startEmailChallenge(
  userId: string,
  email: string,
  locale: string | null,
  purpose: "login" | "signup",
): Promise<AuthChallenge> {
  const db = await import("./db.server");
  const { challengeId, code } = db.createEmailCode(userId, purpose);
  const devCode = await deliverConfirmationCode(email, code, locale);
  return { requiresVerification: true, email, challengeId, devCode };
}

export const signUp = createServerFn({ method: "POST" })
  .validator(parseSignUp)
  .handler(async ({ data }): Promise<AuthChallenge> => {
    const db = await import("./db.server");
    const { SIGNUP_IP_LIMIT } = await import("./auth-rate");
    // Count every signup attempt (success or not) so open-registration spam dies here.
    db.enforceRateLimit(`signup:ip:${db.clientIp()}`, SIGNUP_IP_LIMIT);
    const existing = db.findUserByEmail(data.email);
    if (existing) {
      // Do not reveal that the mailbox is registered: nudge the owner to reset their
      // password (it may have been a stray signup attempt or someone probing), then
      // fail with a generic error indistinguishable from any other signup failure.
      try {
        const { userContentLocale } = await import("./server-locale.server");
        const { mailStrings } = await import("./i18n/server-mail");
        const mails = mailStrings(userContentLocale(db.getUserLocale(existing.id)));
        db.createMail(existing.id, mails.signupAttemptSubject, mails.signupAttemptBody, "security");
        await sendAccountEmail(
          existing.email,
          mails.signupAttemptSubject,
          mails.signupAttemptBody,
          "signup attempt notice",
        );
      } catch (err) {
        log.error("Failed to notify owner about signup attempt", { err });
      }
      throw appError("signUpFailed");
    }
    let user: SessionUser;
    try {
      user = db.createUser(data.email, data.password, data.name || null);
    } catch (err) {
      // Another signup for the same mailbox won the race after our lookup; the
      // UNIQUE constraint must look like any other generic signup failure.
      if (err instanceof Error && /UNIQUE constraint failed.*users\.email/i.test(err.message)) {
        throw appError("signUpFailed");
      }
      throw err;
    }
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
      log.error("Failed to deliver pending bot invites on signup", { err, userId: user.id });
    }
    db.createMail(user.id, mails.welcomeSubject, mails.welcomeBody(data.name || null), "welcome");
    // The account exists, but the session is created only after the email code
    // is confirmed, proving the address really belongs to the person signing up.
    try {
      const challenge = await startEmailChallenge(user.id, user.email, user.locale, "signup");
      await sendAccountEmail(
        user.email,
        mails.welcomeSubject,
        mails.welcomeBody(data.name || null),
        "welcome",
      );
      return challenge;
    } catch (err) {
      // The mailbox is unreachable (SMTP down / not configured in production).
      // Roll the fresh account back so the user can retry signup instead of being
      // stranded on an account they cannot confirm — and can only recover by reset.
      try {
        db.deleteUserAccount(user.id);
      } catch (cleanupErr) {
        log.error("Failed to roll back signup after email delivery failure", {
          err: cleanupErr,
          userId: user.id,
        });
      }
      throw err;
    }
  });

export const signIn = createServerFn({ method: "POST" })
  .validator(parseSignIn)
  .handler(async ({ data }): Promise<AuthChallenge> => {
    const db = await import("./db.server");
    const { LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT } = await import("./auth-rate");
    const ip = db.clientIp();
    // Check both buckets first so a blocked account/IP never reaches password verify.
    db.enforceRateLimit(`login:ip:${ip}`, LOGIN_IP_LIMIT, "loginRateLimited");
    // Five failed attempts in a row pause sign-in for a short cooldown.
    db.enforceRateLimit(`login:email:${data.email}`, LOGIN_EMAIL_LIMIT, "loginRateLimited");
    const user = db.findUserByEmail(data.email);
    if (!user) {
      // Burn one scrypt verify against a throwaway hash so the timing of the
      // unknown-account path matches the wrong-password path (no user oracle).
      db.verifyPasswordDummy(data.password);
      throw appError("invalidCredentials");
    }
    if (!db.verifyPassword(data.password, user.password_hash)) throw appError("invalidCredentials");
    // Only tell a caller with the right password that the account was blocked.
    if (user.is_banned === 1) throw appError("accountBanned");
    // Password is correct; the counters reset once the emailed code is confirmed.
    return startEmailChallenge(user.id, user.email, user.locale, "login");
  });

const CHALLENGE_PATTERN = /^[0-9a-f]{48}$/;

function parseChallenge(input: unknown): string {
  const challengeId =
    typeof (input as { challengeId?: unknown } | null)?.challengeId === "string"
      ? (input as { challengeId: string }).challengeId.trim()
      : "";
  if (!CHALLENGE_PATTERN.test(challengeId)) throw appError("verificationExpired");
  return challengeId;
}

/** Confirms the code from the email and only then opens the session. */
export const confirmEmailCode = createServerFn({ method: "POST" })
  .validator((input: unknown): { challengeId: string; code: string } => {
    const challengeId = parseChallenge(input);
    const code =
      typeof (input as { code?: unknown } | null)?.code === "string"
        ? (input as { code: string }).code
        : "";
    return { challengeId, code };
  })
  .handler(async ({ data }): Promise<SessionUser> => {
    const db = await import("./db.server");
    const { VERIFY_IP_LIMIT } = await import("./auth-rate");
    const { isValidVerificationCode, normalizeVerificationCode } =
      await import("./verification-code");
    const ip = db.clientIp();
    db.enforceRateLimit(`verify:ip:${ip}`, VERIFY_IP_LIMIT);
    const code = normalizeVerificationCode(data.code);
    if (!isValidVerificationCode(code)) throw appError("invalidVerificationCode");
    const result = db.verifyEmailCode(data.challengeId, code);
    if (!result) throw appError("invalidVerificationCode");
    const user = db.getUserById(result.userId);
    if (!user) throw appError("invalidVerificationCode");
    // A challenge started before the block must not open a session after it.
    if (db.isUserBanned(user.id)) throw appError("accountBanned");
    // A confirmed code proves both the password and the mailbox: reset counters.
    db.clearRateLimit(`verify:ip:${ip}`);
    db.clearRateLimit(`login:email:${user.email}`);
    db.clearRateLimit(`login:ip:${ip}`);
    db.setSessionCookie(db.createSession(user.id));
    return user;
  });

/** Replaces the pending challenge's code and mails a new one. */
export const resendEmailCode = createServerFn({ method: "POST" })
  .validator((input: unknown): { challengeId: string } => ({ challengeId: parseChallenge(input) }))
  .handler(async ({ data }): Promise<{ ok: true; devCode: string | null }> => {
    const db = await import("./db.server");
    const { RESEND_IP_LIMIT } = await import("./auth-rate");
    db.enforceRateLimit(`resend:ip:${db.clientIp()}`, RESEND_IP_LIMIT);
    const refreshed = db.refreshEmailCode(data.challengeId);
    if (!refreshed) throw appError("verificationExpired");
    const user = db.getUserById(refreshed.userId);
    if (!user) throw appError("verificationExpired");
    // A blocked account must not receive fresh sign-in codes either.
    if (db.isUserBanned(user.id)) throw appError("accountBanned");
    const devCode = await deliverConfirmationCode(user.email, refreshed.code, user.locale);
    return { ok: true, devCode };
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
    // Public session ids are 16 random bytes hex-encoded (32 chars).
    if (!/^[0-9a-f]{32}$/.test(id)) throw appError("invalidSession");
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
  .validator((input: unknown): { currentPassword: string; password: string } => {
    const currentPassword =
      typeof (input as { currentPassword?: unknown } | null)?.currentPassword === "string"
        ? (input as { currentPassword: string }).currentPassword
        : "";
    const password =
      typeof (input as { password?: unknown } | null)?.password === "string"
        ? (input as { password: string }).password
        : "";
    if (!currentPassword) throw appError("passwordRequired");
    if (currentPassword.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
    if (password.length < 6) throw appError("passwordTooShort");
    if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
    return { currentPassword, password };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const { PASSWORD_CHANGE_LIMIT } = await import("./auth-rate");
    const user = requireUser(db.currentSessionUser());
    db.enforceRateLimit(`pwdchange:${user.id}`, PASSWORD_CHANGE_LIMIT);
    if (!db.verifyUserPassword(user.id, data.currentPassword)) {
      throw appError("wrongPassword");
    }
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
    await sendAccountEmail(
      user.email,
      mails.passwordChangedSubject,
      mails.passwordChangedBody,
      "password changed",
    );
    // The password just changed: kick every other device off, keep the current one.
    db.destroyOtherSessions(user.id);
    return { ok: true };
  });

export const updateDisplayName = createServerFn({ method: "POST" })
  .validator((input: unknown): { name: string } => {
    const name =
      typeof (input as { name?: unknown } | null)?.name === "string"
        ? (input as { name: string }).name.trim()
        : "";
    if (name.length > MAX_NAME_LENGTH) throw appError("displayNameTooLong");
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
    if (
      ![
        "ru",
        "en",
        "de",
        "es",
        "uk",
        "it",
        "fr",
        "be",
        "zh",
        "ja",
        "ko",
        "pt",
        "hi",
        "tr",
        "pl",
      ].includes(locale)
    ) {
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

export type NotificationSettings = {
  /** Send an email when a hosted bot stops with an error. */
  botDownEmail: boolean;
};

export const getNotificationSettings = createServerFn({ method: "POST" }).handler(
  async (): Promise<NotificationSettings> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    return { botDownEmail: db.getUserBotDownEmail(user.id) };
  },
);

export const updateNotificationSettings = createServerFn({ method: "POST" })
  .validator((input: unknown): NotificationSettings => {
    const value = (input as { botDownEmail?: unknown } | null)?.botDownEmail;
    if (typeof value !== "boolean") throw appError("generic");
    return { botDownEmail: value };
  })
  .handler(async ({ data }): Promise<NotificationSettings> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    db.updateUserBotDownEmail(user.id, data.botDownEmail);
    return { botDownEmail: db.getUserBotDownEmail(user.id) };
  });

export type EmailChangeChallenge = {
  /** Unguessable id of the pending change; sent back together with the code. */
  challengeId: string;
  /** The new address the code was mailed to. */
  email: string;
  /** Development only: the code itself when no SMTP transport is configured. */
  devCode: string | null;
};

/**
 * Starts an email change. The password is required so a hijacked session cannot
 * move the account to an attacker's mailbox, and the confirmation code goes to
 * the new address — proving that its owner agrees.
 */
export const requestEmailChange = createServerFn({ method: "POST" })
  .validator((input: unknown): { email: string; password: string } => {
    const i = input as Partial<{ email: string; password: string }> | null;
    const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
    const password = typeof i?.password === "string" ? i.password : "";
    if (!email.includes("@")) throw appError("invalidEmail");
    if (email.length > MAX_EMAIL_LENGTH) throw appError("invalidEmail");
    if (!password) throw appError("passwordRequired");
    if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
    return { email, password };
  })
  .handler(async ({ data }): Promise<EmailChangeChallenge> => {
    const db = await import("./db.server");
    const { PASSWORD_CHANGE_LIMIT } = await import("./auth-rate");
    const user = requireUser(db.currentSessionUser());
    db.enforceRateLimit(`emailchange:${user.id}`, PASSWORD_CHANGE_LIMIT);
    if (!db.verifyUserPassword(user.id, data.password)) throw appError("wrongPassword");
    // The built-in administrator address is managed by ADMIN_EMAIL, so changing it
    // here would only be undone (and duplicate the admin) on the next server start.
    if (user.is_admin) throw appError("adminEmailLocked");
    if (data.email === user.email) throw appError("emailUnchanged");
    const existing = db.findUserByEmail(data.email);
    if (existing && existing.id !== user.id) throw appError("emailTaken");
    const { challengeId, code } = db.createEmailChange(user.id, data.email);
    const devCode = await deliverEmailChangeCode(data.email, code, db.getUserLocale(user.id));
    return { challengeId, email: data.email, devCode };
  });

/** Confirms the code mailed to the new address and switches the account over. */
export const confirmEmailChange = createServerFn({ method: "POST" })
  .validator((input: unknown): { challengeId: string; code: string } => {
    const challengeId = parseChallenge(input);
    const code =
      typeof (input as { code?: unknown } | null)?.code === "string"
        ? (input as { code: string }).code
        : "";
    return { challengeId, code };
  })
  .handler(async ({ data }): Promise<SessionUser> => {
    const db = await import("./db.server");
    const { VERIFY_IP_LIMIT } = await import("./auth-rate");
    const { isValidVerificationCode, normalizeVerificationCode } =
      await import("./verification-code");
    db.enforceRateLimit(`emailchangeverify:ip:${db.clientIp()}`, VERIFY_IP_LIMIT);
    const code = normalizeVerificationCode(data.code);
    if (!isValidVerificationCode(code)) throw appError("invalidVerificationCode");
    const result = db.confirmEmailChange(data.challengeId, code);
    if (!result.ok) {
      throw appError(
        result.reason === "taken"
          ? "emailTaken"
          : result.reason === "banned"
            ? "accountBanned"
            : "invalidVerificationCode",
      );
    }
    const user = db.getUserById(result.userId);
    if (!user) throw appError("invalidVerificationCode");
    // A moved mailbox invalidates every other login, like a password change does.
    db.destroyOtherSessions(user.id);
    const { userContentLocale } = await import("./server-locale.server");
    const { mailStrings } = await import("./i18n/server-mail");
    const mails = mailStrings(userContentLocale(db.getUserLocale(user.id)));
    db.createMail(
      user.id,
      mails.emailChangedSubject,
      mails.emailChangedBody(result.newEmail),
      "email_changed",
    );
    await sendAccountEmail(
      result.newEmail,
      mails.emailChangedSubject,
      mails.emailChangedBody(result.newEmail),
      "email changed",
    );
    // Warn the OLD mailbox: if the owner did not ask for this, they still have a
    // recent message explaining why sign-in no longer works. Best-effort only.
    try {
      const { sendEmail } = await import("./email.server");
      await sendEmail({
        to: result.oldEmail,
        subject: mails.emailChangedSubject,
        text: mails.emailChangedBody(result.newEmail),
      });
    } catch (err) {
      log.error("Failed to notify the old address about the email change", {
        err,
        userId: user.id,
      });
    }
    return user;
  });

/** Replaces the pending email-change code and mails a new one to the new address. */
export const resendEmailChangeCode = createServerFn({ method: "POST" })
  .validator((input: unknown): { challengeId: string } => ({ challengeId: parseChallenge(input) }))
  .handler(async ({ data }): Promise<{ ok: true; devCode: string | null }> => {
    const db = await import("./db.server");
    const { RESEND_IP_LIMIT } = await import("./auth-rate");
    db.enforceRateLimit(`resend:ip:${db.clientIp()}`, RESEND_IP_LIMIT);
    const refreshed = db.refreshEmailChangeCode(data.challengeId);
    if (!refreshed) throw appError("verificationExpired");
    const user = db.getUserById(refreshed.userId);
    if (!user) throw appError("verificationExpired");
    // A blocked account must not receive fresh email-change codes either.
    if (db.isUserBanned(user.id)) throw appError("accountBanned");
    const devCode = await deliverEmailChangeCode(
      refreshed.newEmail,
      refreshed.code,
      db.getUserLocale(refreshed.userId),
    );
    return { ok: true, devCode };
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
  if (email.length > MAX_EMAIL_LENGTH) throw appError("invalidEmail");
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
 * Starts a password reset. The link is emailed to the account address when SMTP
 * is configured and also stored in the in-app mailbox. Unknown emails get the
 * same response and the same code path (only no mail is created), so the form
 * cannot be used to probe which addresses are registered.
 *
 * Development escape hatch: setting DEV_RETURN_RESET_TOKEN=1 makes the server
 * return the token so local dev can open the reset link without mail. NEVER
 * set this in production — it hands the reset token to whoever asked for it.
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
    const resetPath = `/reset-password/${token}`;
    db.createMail(
      user.id,
      mails.passwordResetRequestedSubject,
      mails.passwordResetRequestedBody(resetPath),
      "password_reset",
    );
    // The real email carries an absolute link; a failed delivery is not reported
    // to the caller (that would reveal the account) and the reset stays pending.
    const { sendEmail } = await import("./email.server");
    await sendEmail({
      to: user.email,
      subject: mails.passwordResetRequestedSubject,
      text: mails.passwordResetRequestedBody(`${db.appBaseUrl()}${resetPath}`),
    });
    if (process.env["DEV_RETURN_RESET_TOKEN"] === "1") {
      // Local development only (see the doc comment above). Never log the token.
      return { ok: true, token };
    }
    return { ok: true, token: null };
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
    if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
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
    const user = db.getUserById(userId);
    if (user) {
      await sendAccountEmail(
        user.email,
        mails.passwordChangedSubject,
        mails.passwordResetDoneBody,
        "password reset notice",
      );
    }
    return { ok: true };
  });

/**
 * Returns the current account's own data as a JSON file download. Includes
 * profile, bots, templates, mail, sessions, reviews and shared access; never
 * password hashes, tokens or secret values.
 */
export const exportAccountData = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ filename: string; content: string }> => {
    const db = await import("./db.server");
    const user = requireUser(db.currentSessionUser());
    const data = db.exportUserData(user.id);
    const day = new Date().toISOString().slice(0, 10);
    return {
      filename: `anyconstructor-account-${day}.json`,
      content: JSON.stringify(data, null, 2),
    };
  },
);

/** Irreversibly deletes the current account after confirming its password. */
export const deleteAccount = createServerFn({ method: "POST" })
  .validator((input: unknown): { password: string } => {
    const password =
      typeof (input as { password?: unknown } | null)?.password === "string"
        ? (input as { password: string }).password
        : "";
    if (!password) throw appError("passwordRequired");
    if (password.length > MAX_PASSWORD_LENGTH) throw appError("passwordTooLong");
    return { password };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const { PASSWORD_CHANGE_LIMIT } = await import("./auth-rate");
    const user = requireUser(db.currentSessionUser());
    db.enforceRateLimit(`delete-account:${user.id}`, PASSWORD_CHANGE_LIMIT);
    if (!db.verifyUserPassword(user.id, data.password)) throw appError("wrongPassword");
    // The database rows cascade away with the account, but the hosted child
    // processes and their working directories are managed in memory/on disk and
    // would keep polling the platform forever. Stop and remove them first.
    const { removeHosting } = await import("./hosting.server");
    const { removeBotMediaDir } = await import("./media.server");
    for (const bot of db.listBots(user.id)) {
      if (bot.user_id !== user.id) continue; // shared bots belong to someone else
      try {
        await removeHosting(bot.id);
      } catch (err) {
        log.error("Failed to stop hosted bot during account deletion", { err, botId: bot.id });
      }
      try {
        removeBotMediaDir(bot.id);
      } catch (err) {
        log.error("Failed to remove bot media during account deletion", { err, botId: bot.id });
      }
    }
    db.deleteUserAccount(user.id);
    return { ok: true };
  });
