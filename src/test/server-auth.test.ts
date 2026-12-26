import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

const mails = {
  verificationCodeSubject: "Your code",
  verificationCodeBody: (code: string) => `code ${code}`,
  signupAttemptSubject: "Signup attempt",
  signupAttemptBody: "Someone tried",
  inviteSubject: "Invite",
  inviteBody: (inviter: string, bot: string) => `${inviter}: ${bot}`,
  welcomeSubject: "Welcome",
  welcomeBody: (name: string | null) => `Hi ${name ?? "there"}`,
  passwordChangedSubject: "Password changed",
  passwordChangedBody: "changed",
  passwordResetRequestedSubject: "Reset",
  passwordResetRequestedBody: (path: string) => `reset at ${path}`,
  passwordResetDoneBody: "done",
  emailChangeCodeSubject: "Confirm new email",
  emailChangeCodeBody: (code: string) => `change code ${code}`,
  emailChangedSubject: "Email changed",
  emailChangedBody: (newEmail: string) => `now ${newEmail}`,
};

vi.mock("@/lib/db.server", () => ({
  createEmailCode: vi.fn(),
  enforceRateLimit: vi.fn(),
  clientIp: vi.fn(() => "127.0.0.1"),
  findUserByEmail: vi.fn(),
  getUserLocale: vi.fn(() => "en"),
  createMail: vi.fn(),
  createUser: vi.fn(),
  pendingInvitesForEmail: vi.fn(() => []),
  deleteUserAccount: vi.fn(),
  exportUserData: vi.fn(),
  verifyPasswordDummy: vi.fn(),
  verifyPassword: vi.fn(),
  verifyEmailCode: vi.fn(),
  getUserById: vi.fn(),
  isUserBanned: vi.fn(() => false),
  clearRateLimit: vi.fn(),
  createSession: vi.fn(() => "session-token"),
  setSessionCookie: vi.fn(),
  refreshEmailCode: vi.fn(),
  createEmailChange: vi.fn(),
  confirmEmailChange: vi.fn(),
  refreshEmailChangeCode: vi.fn(),
  destroyCurrentSession: vi.fn(),
  currentSessionUser: vi.fn(),
  listUserSessions: vi.fn(),
  revokeSession: vi.fn(),
  destroyAllSessions: vi.fn(),
  verifyUserPassword: vi.fn(),
  updateUserPassword: vi.fn(),
  destroyOtherSessions: vi.fn(),
  updateUserName: vi.fn(),
  updateUserLocale: vi.fn(),
  getUserBotDownEmail: vi.fn(() => true),
  updateUserBotDownEmail: vi.fn(),
  createPasswordReset: vi.fn(),
  appBaseUrl: vi.fn(() => "https://app.example.com"),
  findActivePasswordReset: vi.fn(),
  consumePasswordReset: vi.fn(),
  listBots: vi.fn(() => []),
}));

vi.mock("@/lib/email.server", () => ({
  isEmailConfigured: vi.fn(() => false),
  sendEmail: vi.fn(async () => true),
}));

vi.mock("@/lib/server-locale.server", () => ({
  userContentLocale: () => "en",
}));

vi.mock("@/lib/i18n/server-mail", () => ({
  mailStrings: () => mails,
}));

vi.mock("@/lib/hosting.server", () => ({
  removeHosting: vi.fn(async () => undefined),
}));

vi.mock("@/lib/media.server", () => ({
  removeBotMediaDir: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { isEmailConfigured, sendEmail } from "@/lib/email.server";
import { removeHosting } from "@/lib/hosting.server";
import { removeBotMediaDir } from "@/lib/media.server";
import {
  checkPasswordReset,
  confirmEmailChange,
  confirmEmailCode,
  deleteAccount,
  exportAccountData,
  getSessionUser,
  listSessions,
  requestEmailChange,
  requestPasswordReset,
  resendEmailChangeCode,
  resendEmailCode,
  resetPassword,
  revokeSession,
  signIn,
  signOut,
  signOutEverywhere,
  signUp,
  updateDisplayName,
  updateLocale,
  getNotificationSettings,
  updateNotificationSettings,
  updatePassword,
} from "@/lib/auth";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  is_admin: false,
};

const challenge = { challengeId: "a".repeat(48), code: "123456" };

afterEach(() => {
  delete process.env["DEV_RETURN_RESET_TOKEN"];
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.clientIp).mockReturnValue("127.0.0.1");
  vi.mocked(db.getUserLocale).mockReturnValue("en");
  vi.mocked(db.createSession).mockReturnValue("session-token" as never);
  vi.mocked(db.pendingInvitesForEmail).mockReturnValue([] as never);
  vi.mocked(db.listBots).mockReturnValue([] as never);
  vi.mocked(db.isUserBanned).mockReturnValue(false);
  vi.mocked(isEmailConfigured).mockReturnValue(false as never);
  vi.mocked(sendEmail).mockResolvedValue(true as never);
});

describe("sign up validation", () => {
  it("requires consent, a valid email, and sane lengths", async () => {
    expect(
      await errorCodeOf(signUp, { email: "a@b.c", password: "123456", name: "", agree: false }),
    ).toBe("consentRequired");
    expect(await errorCodeOf(signUp, { email: "nope", password: "123456", agree: true })).toBe(
      "invalidEmail",
    );
    expect(
      await errorCodeOf(signUp, {
        email: `${"a".repeat(250)}@x.com`,
        password: "123456",
        agree: true,
      }),
    ).toBe("invalidEmail");
    expect(await errorCodeOf(signUp, { email: "a@b.c", password: "12345", agree: true })).toBe(
      "passwordTooShort",
    );
    expect(
      await errorCodeOf(signUp, { email: "a@b.c", password: "x".repeat(129), agree: true }),
    ).toBe("passwordTooLong");
    expect(
      await errorCodeOf(signUp, {
        email: "a@b.c",
        password: "123456",
        name: "n".repeat(81),
        agree: true,
      }),
    ).toBe("displayNameTooLong");
  });
});

describe("sign up", () => {
  it("creates the account, queues mail and returns a dev challenge", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);

    const result = await callServerFn(signUp, {
      email: "User@Example.com ",
      password: "123456",
      name: " User ",
      agree: true,
    });

    expect(result).toEqual({
      requiresVerification: true,
      email: "user@example.com",
      challengeId: challenge.challengeId,
      devCode: "123456",
    });
    expect(db.createUser).toHaveBeenCalledWith("user@example.com", "123456", "User");
    expect(db.createMail).toHaveBeenCalledWith("u1", "Welcome", "Hi User", "welcome");
    expect(sendEmail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "Welcome",
      text: "Hi User",
    });
    expect(db.createEmailCode).toHaveBeenCalledWith("u1", "signup");
    expect(db.enforceRateLimit).toHaveBeenCalledWith("signup:ip:127.0.0.1", expect.anything());
  });

  it("delivers pending invitations on signup", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.mocked(db.pendingInvitesForEmail).mockReturnValue([
      { token: "tok", botName: "Bot", inviterName: "Alice" },
    ] as never);

    await callServerFn(signUp, { email: "user@example.com", password: "123456", agree: true });

    expect(db.createMail).toHaveBeenCalledWith(
      "u1",
      "Invite",
      "Alice: Bot",
      "invite",
      JSON.stringify({ token: "tok", botName: "Bot" }),
    );
  });

  it("hides an already registered mailbox behind a generic error", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(user as never);
    expect(
      await errorCodeOf(signUp, { email: "user@example.com", password: "123456", agree: true }),
    ).toBe("signUpFailed");
    expect(db.createMail).toHaveBeenCalledWith("u1", "Signup attempt", "Someone tried", "security");
    expect(sendEmail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "Signup attempt",
      text: "Someone tried",
    });
  });

  it("maps a duplicate-email race on insert to the generic signup failure", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockImplementation(() => {
      throw new Error("UNIQUE constraint failed: users.email");
    });
    expect(
      await errorCodeOf(signUp, { email: "race@example.com", password: "123456", agree: true }),
    ).toBe("signUpFailed");
    expect(db.createEmailCode).not.toHaveBeenCalled();
  });

  it("rethrows unrelated database failures during signup", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockImplementation(() => {
      throw new Error("disk I/O error");
    });
    await expect(
      callServerFn(signUp, { email: "boom@example.com", password: "123456", agree: true }),
    ).rejects.toThrow("disk I/O error");
  });

  it("rolls the fresh account back when the code cannot be delivered", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.mocked(isEmailConfigured).mockReturnValue(true as never);
    vi.mocked(sendEmail).mockResolvedValue(false as never);

    expect(
      await errorCodeOf(signUp, { email: "user@example.com", password: "123456", agree: true }),
    ).toBe("emailDeliveryFailed");
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
  });

  it("fails signup when production has no mail transport", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.stubEnv("NODE_ENV", "production");

    expect(
      await errorCodeOf(signUp, { email: "user@example.com", password: "123456", agree: true }),
    ).toBe("emailNotConfigured");
    vi.unstubAllEnvs();
  });

  it("returns no dev code when the email really was sent", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.mocked(isEmailConfigured).mockReturnValue(true as never);

    const result = await callServerFn<{ devCode: string | null }>(signUp, {
      email: "user@example.com",
      password: "123456",
      agree: true,
    });
    expect(result.devCode).toBeNull();
    expect(sendEmail).toHaveBeenCalled();
  });
});

describe("sign in", () => {
  it("validates email and password", async () => {
    expect(await errorCodeOf(signIn, { email: "nope", password: "x" })).toBe("invalidEmail");
    expect(await errorCodeOf(signIn, { email: "a@b.c" })).toBe("passwordRequired");
    expect(await errorCodeOf(signIn, { email: "a@b.c", password: "x".repeat(129) })).toBe(
      "passwordTooLong",
    );
    expect(
      await errorCodeOf(signIn, { email: `${"a".repeat(250)}@x.com`, password: "secret" }),
    ).toBe("invalidEmail");
  });

  it("burns a dummy hash for unknown accounts", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    expect(await errorCodeOf(signIn, { email: "user@example.com", password: "123456" })).toBe(
      "invalidCredentials",
    );
    expect(db.verifyPasswordDummy).toHaveBeenCalledWith("123456");
  });

  it("rejects a wrong password", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ ...user, password_hash: "h" } as never);
    vi.mocked(db.verifyPassword).mockReturnValue(false as never);
    expect(await errorCodeOf(signIn, { email: "user@example.com", password: "bad" })).toBe(
      "invalidCredentials",
    );
  });

  it("starts an email challenge after a correct password", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ ...user, password_hash: "h" } as never);
    vi.mocked(db.verifyPassword).mockReturnValue(true as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);

    const result = await callServerFn<{ challengeId: string; devCode: string | null }>(signIn, {
      email: "user@example.com",
      password: "123456",
    });
    expect(result.challengeId).toBe(challenge.challengeId);
    expect(result.devCode).toBe("123456");
  });

  it("refuses a blocked account only after the correct password", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({
      ...user,
      password_hash: "h",
      is_banned: 1,
    } as never);
    vi.mocked(db.verifyPassword).mockReturnValue(true as never);

    expect(await errorCodeOf(signIn, { email: "user@example.com", password: "123456" })).toBe(
      "accountBanned",
    );
    expect(db.createEmailCode).not.toHaveBeenCalled();

    vi.mocked(db.verifyPassword).mockReturnValue(false as never);
    expect(await errorCodeOf(signIn, { email: "user@example.com", password: "bad" })).toBe(
      "invalidCredentials",
    );
  });
});

describe("email code confirmation", () => {
  const valid = { challengeId: "a".repeat(48), code: "123456" };

  it("validates the challenge id shape", async () => {
    expect(await errorCodeOf(confirmEmailCode, { challengeId: "nope", code: "123456" })).toBe(
      "verificationExpired",
    );
  });

  it("rejects a malformed code", async () => {
    expect(await errorCodeOf(confirmEmailCode, { challengeId: "a".repeat(48), code: "x" })).toBe(
      "invalidVerificationCode",
    );
  });

  it("rejects an unverifiable code", async () => {
    vi.mocked(db.verifyEmailCode).mockReturnValue(undefined as never);
    expect(await errorCodeOf(confirmEmailCode, valid)).toBe("invalidVerificationCode");
  });

  it("rejects a code whose user vanished", async () => {
    vi.mocked(db.verifyEmailCode).mockReturnValue({ userId: "u1" } as never);
    vi.mocked(db.getUserById).mockReturnValue(undefined as never);
    expect(await errorCodeOf(confirmEmailCode, valid)).toBe("invalidVerificationCode");
  });

  it("opens a session and resets counters after a valid code", async () => {
    vi.mocked(db.verifyEmailCode).mockReturnValue({ userId: "u1" } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);

    await expect(callServerFn(confirmEmailCode, valid)).resolves.toEqual(user);
    expect(db.clearRateLimit).toHaveBeenCalledWith("login:email:user@example.com");
    expect(db.createSession).toHaveBeenCalledWith("u1");
    expect(db.setSessionCookie).toHaveBeenCalledWith("session-token");
  });

  it("refuses to open a session for an account blocked mid-challenge", async () => {
    vi.mocked(db.verifyEmailCode).mockReturnValue({ userId: "u1" } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);
    vi.mocked(db.isUserBanned).mockReturnValue(true);

    expect(await errorCodeOf(confirmEmailCode, valid)).toBe("accountBanned");
    expect(db.createSession).not.toHaveBeenCalled();
    expect(db.setSessionCookie).not.toHaveBeenCalled();
  });
});

describe("resend, sign out and sessions", () => {
  it("refreshes a pending challenge", async () => {
    vi.mocked(db.refreshEmailCode).mockReturnValue({ userId: "u1", code: "654321" } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);
    await expect(callServerFn(resendEmailCode, { challengeId: "a".repeat(48) })).resolves.toEqual({
      ok: true,
      devCode: "654321",
    });
  });

  it("refuses to resend a code to a blocked account", async () => {
    vi.mocked(db.refreshEmailCode).mockReturnValue({ userId: "u1", code: "654321" } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);
    vi.mocked(db.isUserBanned).mockReturnValue(true);
    expect(await errorCodeOf(resendEmailCode, { challengeId: "a".repeat(48) })).toBe(
      "accountBanned",
    );
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reports an expired or unknown challenge", async () => {
    vi.mocked(db.refreshEmailCode).mockReturnValue(undefined as never);
    expect(await errorCodeOf(resendEmailCode, { challengeId: "a".repeat(48) })).toBe(
      "verificationExpired",
    );
    vi.mocked(db.refreshEmailCode).mockReturnValue({ userId: "u1", code: "1" } as never);
    vi.mocked(db.getUserById).mockReturnValue(undefined as never);
    expect(await errorCodeOf(resendEmailCode, { challengeId: "a".repeat(48) })).toBe(
      "verificationExpired",
    );
  });

  it("signs out and reports the session user", async () => {
    await expect(callServerFn(signOut)).resolves.toEqual({ ok: true });
    expect(db.destroyCurrentSession).toHaveBeenCalled();

    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    await expect(callServerFn(getSessionUser)).resolves.toEqual(user);
  });

  it("lists sessions only for a signed-in user", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null as never);
    expect(await errorCodeOf(listSessions)).toBe("unauthorized");
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.listUserSessions).mockReturnValue([{ id: "s1" }] as never);
    await expect(callServerFn(listSessions)).resolves.toEqual([{ id: "s1" }]);
  });

  it("revokes a session by its 32-char id", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.revokeSession).mockReturnValue(true as never);
    await expect(callServerFn(revokeSession, { id: "a".repeat(32) })).resolves.toEqual({
      ok: true,
    });
    expect(db.revokeSession).toHaveBeenCalledWith("u1", "a".repeat(32));

    vi.mocked(db.revokeSession).mockReturnValue(false as never);
    expect(await errorCodeOf(revokeSession, { id: "a".repeat(32) })).toBe("sessionEnded");
    expect(await errorCodeOf(revokeSession, { id: "short" })).toBe("invalidSession");
  });

  it("signs out everywhere", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.destroyAllSessions).mockReturnValue(3 as never);
    await expect(callServerFn(signOutEverywhere)).resolves.toEqual({ ok: true, count: 3 });
  });
});

describe("profile updates", () => {
  it("validates the password change input", async () => {
    expect(await errorCodeOf(updatePassword, { password: "123456" })).toBe("passwordRequired");
    expect(await errorCodeOf(updatePassword, { currentPassword: "x", password: "1" })).toBe(
      "passwordTooShort",
    );
    expect(
      await errorCodeOf(updatePassword, {
        currentPassword: "x",
        password: "1".repeat(129),
      }),
    ).toBe("passwordTooLong");
    expect(
      await errorCodeOf(updatePassword, {
        currentPassword: "x".repeat(129),
        password: "123456",
      }),
    ).toBe("passwordTooLong");
  });

  it("changes the password, mails the user and drops other sessions", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(true as never);

    await expect(
      callServerFn(updatePassword, { currentPassword: "old", password: "newpass" }),
    ).resolves.toEqual({ ok: true });
    expect(db.updateUserPassword).toHaveBeenCalledWith("u1", "newpass");
    expect(db.destroyOtherSessions).toHaveBeenCalledWith("u1");
    expect(db.createMail).toHaveBeenCalledWith(
      "u1",
      "Password changed",
      "changed",
      "password_changed",
    );
    expect(sendEmail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "Password changed",
      text: "changed",
    });
  });

  it("rejects a wrong current password", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(false as never);
    expect(await errorCodeOf(updatePassword, { currentPassword: "bad", password: "newpass" })).toBe(
      "wrongPassword",
    );
  });

  it("updates the display name and locale", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    await expect(callServerFn(updateDisplayName, { name: "  New  " })).resolves.toEqual({
      ok: true,
    });
    expect(db.updateUserName).toHaveBeenCalledWith("u1", "New");
    await expect(callServerFn(updateDisplayName, { name: "   " })).resolves.toEqual({ ok: true });
    expect(db.updateUserName).toHaveBeenLastCalledWith("u1", null);

    await expect(callServerFn(updateLocale, { locale: " RU " })).resolves.toEqual({ ok: true });
    expect(db.updateUserLocale).toHaveBeenCalledWith("u1", "ru");
    expect(await errorCodeOf(updateLocale, { locale: "xx" })).toBe("invalidLocale");
    expect(await errorCodeOf(updateDisplayName, { name: "n".repeat(81) })).toBe(
      "displayNameTooLong",
    );
  });

  it("reads and updates the bot crash email preference", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.getUserBotDownEmail).mockReturnValueOnce(true);
    await expect(callServerFn(getNotificationSettings)).resolves.toEqual({ botDownEmail: true });

    vi.mocked(db.getUserBotDownEmail).mockReturnValueOnce(false);
    await expect(
      callServerFn(updateNotificationSettings, { botDownEmail: false }),
    ).resolves.toEqual({ botDownEmail: false });
    expect(db.updateUserBotDownEmail).toHaveBeenCalledWith("u1", false);

    expect(await errorCodeOf(updateNotificationSettings, { botDownEmail: "no" })).toBe("generic");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(getNotificationSettings)).toBe("unauthorized");
  });
});

describe("email change", () => {
  const challengeId = "b".repeat(48);

  it("validates the new address and the password", async () => {
    expect(await errorCodeOf(requestEmailChange, { email: "nope", password: "x" })).toBe(
      "invalidEmail",
    );
    expect(
      await errorCodeOf(requestEmailChange, {
        email: `${"a".repeat(250)}@x.com`,
        password: "x",
      }),
    ).toBe("invalidEmail");
    expect(await errorCodeOf(requestEmailChange, { email: "new@example.com", password: "" })).toBe(
      "passwordRequired",
    );
    expect(
      await errorCodeOf(requestEmailChange, {
        email: "new@example.com",
        password: "x".repeat(129),
      }),
    ).toBe("passwordTooLong");
  });

  it("requires a session and the current password", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null as never);
    expect(await errorCodeOf(requestEmailChange, { email: "new@example.com", password: "x" })).toBe(
      "unauthorized",
    );

    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(false as never);
    expect(
      await errorCodeOf(requestEmailChange, { email: "new@example.com", password: "bad" }),
    ).toBe("wrongPassword");
  });

  it("refuses the same address, a taken address and the seeded administrator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(true as never);
    expect(
      await errorCodeOf(requestEmailChange, { email: "user@example.com", password: "x" }),
    ).toBe("emailUnchanged");

    vi.mocked(db.findUserByEmail).mockReturnValue({ id: "u2" } as never);
    expect(
      await errorCodeOf(requestEmailChange, { email: "taken@example.com", password: "x" }),
    ).toBe("emailTaken");

    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.currentSessionUser).mockReturnValue({ ...user, is_admin: true } as never);
    expect(await errorCodeOf(requestEmailChange, { email: "new@example.com", password: "x" })).toBe(
      "adminEmailLocked",
    );
    expect(db.createEmailChange).not.toHaveBeenCalled();
  });

  it("mails the code to the new address and returns it in development", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(true as never);
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createEmailChange).mockReturnValue({
      challengeId,
      code: "ABC123",
      expiresAt: "",
    } as never);

    await expect(
      callServerFn(requestEmailChange, { email: " NEW@Example.com ", password: "secret" }),
    ).resolves.toEqual({ challengeId, email: "new@example.com", devCode: "ABC123" });
    expect(db.createEmailChange).toHaveBeenCalledWith("u1", "new@example.com");
    expect(db.enforceRateLimit).toHaveBeenCalledWith("emailchange:u1", expect.anything());
  });

  it("switches the address, drops other sessions and warns the old mailbox", async () => {
    vi.mocked(db.confirmEmailChange).mockReturnValue({
      ok: true,
      userId: "u1",
      oldEmail: "old@example.com",
      newEmail: "new@example.com",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue({ ...user, email: "new@example.com" } as never);

    await expect(
      callServerFn(confirmEmailChange, { challengeId, code: "abc-123" }),
    ).resolves.toEqual({ ...user, email: "new@example.com" });
    expect(db.confirmEmailChange).toHaveBeenCalledWith(challengeId, "ABC123");
    expect(db.destroyOtherSessions).toHaveBeenCalledWith("u1");
    expect(db.createMail).toHaveBeenCalledWith(
      "u1",
      "Email changed",
      "now new@example.com",
      "email_changed",
    );
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "old@example.com" }));
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "new@example.com", subject: "Email changed" }),
    );
  });

  it("keeps the change when warning the old mailbox fails", async () => {
    vi.mocked(db.confirmEmailChange).mockReturnValue({
      ok: true,
      userId: "u1",
      oldEmail: "old@example.com",
      newEmail: "new@example.com",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue({ ...user, email: "new@example.com" } as never);
    vi.mocked(sendEmail).mockRejectedValue(new Error("smtp down") as never);

    await expect(
      callServerFn(confirmEmailChange, { challengeId, code: "ABC123" }),
    ).resolves.toEqual({ ...user, email: "new@example.com" });
    expect(db.createMail).toHaveBeenCalled();
  });

  it("fails the email change when the code cannot be delivered", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createEmailChange).mockReturnValue({
      challengeId,
      code: "ABC123",
      expiresAt: "",
    } as never);
    vi.mocked(isEmailConfigured).mockReturnValue(true as never);
    vi.mocked(sendEmail).mockResolvedValue(false as never);

    expect(
      await errorCodeOf(requestEmailChange, { email: "new@example.com", password: "secret" }),
    ).toBe("emailDeliveryFailed");
  });

  it("rejects a wrong code and an address taken in the meantime", async () => {
    vi.mocked(db.confirmEmailChange).mockReturnValue({ ok: false, reason: "invalid" } as never);
    expect(await errorCodeOf(confirmEmailChange, { challengeId, code: "ABC123" })).toBe(
      "invalidVerificationCode",
    );
    vi.mocked(db.confirmEmailChange).mockReturnValue({ ok: false, reason: "taken" } as never);
    expect(await errorCodeOf(confirmEmailChange, { challengeId, code: "ABC123" })).toBe(
      "emailTaken",
    );
    vi.mocked(db.confirmEmailChange).mockReturnValue({ ok: false, reason: "banned" } as never);
    expect(await errorCodeOf(confirmEmailChange, { challengeId, code: "ABC123" })).toBe(
      "accountBanned",
    );
    expect(await errorCodeOf(confirmEmailChange, { challengeId, code: "bad" })).toBe(
      "invalidVerificationCode",
    );
    expect(await errorCodeOf(confirmEmailChange, { challengeId: "short", code: "ABC123" })).toBe(
      "verificationExpired",
    );
  });

  it("rejects an email change whose account vanished after confirmation", async () => {
    vi.mocked(db.confirmEmailChange).mockReturnValue({
      ok: true,
      userId: "u1",
      oldEmail: "old@example.com",
      newEmail: "new@example.com",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue(null as never);
    expect(await errorCodeOf(confirmEmailChange, { challengeId, code: "ABC123" })).toBe(
      "invalidVerificationCode",
    );
  });

  it("rejects a resend whose account vanished after refreshing", async () => {
    vi.mocked(db.refreshEmailChangeCode).mockReturnValue({
      userId: "u1",
      newEmail: "new@example.com",
      code: "XYZ789",
      expiresAt: "",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue(null as never);
    expect(await errorCodeOf(resendEmailChangeCode, { challengeId })).toBe("verificationExpired");
  });

  it("refuses to resend an email-change code to a blocked account", async () => {
    vi.mocked(db.refreshEmailChangeCode).mockReturnValue({
      userId: "u1",
      newEmail: "new@example.com",
      code: "XYZ789",
      expiresAt: "",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);
    vi.mocked(db.isUserBanned).mockReturnValue(true);
    expect(await errorCodeOf(resendEmailChangeCode, { challengeId })).toBe("accountBanned");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("resends the code to the new address", async () => {
    vi.mocked(db.refreshEmailChangeCode).mockReturnValue({
      userId: "u1",
      newEmail: "new@example.com",
      code: "XYZ789",
      expiresAt: "",
    } as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);

    await expect(callServerFn(resendEmailChangeCode, { challengeId })).resolves.toEqual({
      ok: true,
      devCode: "XYZ789",
    });

    vi.mocked(db.refreshEmailChangeCode).mockReturnValue(undefined as never);
    expect(await errorCodeOf(resendEmailChangeCode, { challengeId })).toBe("verificationExpired");
  });
});

describe("password reset", () => {
  const token = "b".repeat(64);

  it("does not reveal whether the email exists", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    await expect(callServerFn(requestPasswordReset, { email: "x@y.z" })).resolves.toEqual({
      ok: true,
      token: null,
    });
    expect(db.createPasswordReset).not.toHaveBeenCalled();
  });

  it("stores a reset link and mails it", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(user as never);
    vi.mocked(db.createPasswordReset).mockReturnValue({ token } as never);

    await expect(
      callServerFn(requestPasswordReset, { email: "user@example.com" }),
    ).resolves.toEqual({ ok: true, token: null });
    expect(db.createMail).toHaveBeenCalledWith(
      "u1",
      "Reset",
      `reset at /reset-password/${token}`,
      "password_reset",
    );
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "user@example.com" }));
  });

  it("returns the reset token only behind the dev flag", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(user as never);
    vi.mocked(db.createPasswordReset).mockReturnValue({ token } as never);
    process.env["DEV_RETURN_RESET_TOKEN"] = "1";

    await expect(
      callServerFn(requestPasswordReset, { email: "user@example.com" }),
    ).resolves.toEqual({ ok: true, token });
  });

  it("validates reset emails and tokens", async () => {
    expect(await errorCodeOf(requestPasswordReset, { email: "nope" })).toBe("invalidEmail");
    expect(await errorCodeOf(checkPasswordReset, { token: "bad" })).toBe("invalidResetLink");
    expect(await errorCodeOf(resetPassword, { token: "bad", password: "123456" })).toBe(
      "invalidResetLink",
    );
    expect(await errorCodeOf(resetPassword, { token, password: "1" })).toBe("passwordTooShort");
  });

  it("reports whether a reset link is still usable", async () => {
    vi.mocked(db.findActivePasswordReset).mockReturnValue({} as never);
    await expect(callServerFn(checkPasswordReset, { token })).resolves.toEqual({ valid: true });
    vi.mocked(db.findActivePasswordReset).mockReturnValue(null as never);
    await expect(callServerFn(checkPasswordReset, { token })).resolves.toEqual({ valid: false });
  });

  it("consumes the link, sets the new password and mails the user", async () => {
    vi.mocked(db.consumePasswordReset).mockReturnValue("u1" as never);
    vi.mocked(db.getUserById).mockReturnValue(user as never);
    await expect(callServerFn(resetPassword, { token, password: "newpass" })).resolves.toEqual({
      ok: true,
    });
    expect(db.createMail).toHaveBeenCalledWith(
      "u1",
      "Password changed",
      "done",
      "password_changed",
    );
    expect(sendEmail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: "Password changed",
      text: "done",
    });
  });

  it("rejects an expired reset link", async () => {
    vi.mocked(db.consumePasswordReset).mockReturnValue(undefined as never);
    expect(await errorCodeOf(resetPassword, { token, password: "newpass" })).toBe(
      "resetLinkInvalid",
    );
  });
});

describe("account data export", () => {
  it("requires a signed-in user", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(exportAccountData)).toBe("unauthorized");
  });

  it("returns a JSON download of the account data", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.exportUserData).mockReturnValue({ account: { id: "u1" }, bots: [] } as never);

    const result = await callServerFn<{ filename: string; content: string }>(exportAccountData);
    expect(result.filename).toMatch(/^anyconstructor-account-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(result.content)).toEqual({ account: { id: "u1" }, bots: [] });
    expect(db.exportUserData).toHaveBeenCalledWith("u1");
  });
});

describe("account deletion", () => {
  it("requires a password", async () => {
    expect(await errorCodeOf(deleteAccount, { password: "" })).toBe("passwordRequired");
    expect(await errorCodeOf(deleteAccount, { password: "x".repeat(129) })).toBe("passwordTooLong");
  });

  it("stops hosted bots and deletes the account", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(true as never);
    vi.mocked(db.listBots).mockReturnValue([
      { id: "b1", user_id: "u1" },
      { id: "b2", user_id: "other" },
    ] as never);

    await expect(callServerFn(deleteAccount, { password: "mine" })).resolves.toEqual({ ok: true });
    expect(removeHosting).toHaveBeenCalledTimes(1);
    expect(removeHosting).toHaveBeenCalledWith("b1");
    expect(removeBotMediaDir).toHaveBeenCalledTimes(1);
    expect(removeBotMediaDir).toHaveBeenCalledWith("b1");
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
  });

  it("rejects a wrong password", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(false as never);
    expect(await errorCodeOf(deleteAccount, { password: "wrong" })).toBe("wrongPassword");
  });

  it("keeps deleting the account when a hosted bot cannot be stopped", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
    vi.mocked(db.verifyUserPassword).mockReturnValue(true as never);
    vi.mocked(db.listBots).mockReturnValue([{ id: "b1", user_id: "u1" }] as never);
    vi.mocked(removeHosting).mockRejectedValueOnce(new Error("already gone"));

    await expect(callServerFn(deleteAccount, { password: "mine" })).resolves.toEqual({ ok: true });
    expect(errors).toHaveBeenCalled();
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
    errors.mockRestore();
  });
});

describe("auth: failure branches", () => {
  it("rejects reset emails and passwords over the hard limits", async () => {
    expect(await errorCodeOf(requestPasswordReset, { email: `${"a".repeat(250)}@x.com` })).toBe(
      "invalidEmail",
    );
    expect(
      await errorCodeOf(resetPassword, { token: "b".repeat(64), password: "x".repeat(129) }),
    ).toBe("passwordTooLong");
  });

  it("still hides a registered mailbox when the nudge mail cannot be stored", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.findUserByEmail).mockReturnValue(user as never);
    vi.mocked(db.createMail).mockImplementationOnce(() => {
      throw new Error("mail table locked");
    });

    expect(
      await errorCodeOf(signUp, { email: "user@example.com", password: "123456", agree: true }),
    ).toBe("signUpFailed");
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("finishes signup even when pending invitations cannot be delivered", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.mocked(db.pendingInvitesForEmail).mockImplementationOnce(() => {
      throw new Error("invite lookup failed");
    });

    const result = await callServerFn<{ devCode: string | null }>(signUp, {
      email: "user@example.com",
      password: "123456",
      agree: true,
    });
    expect(result.devCode).toBe(challenge.code);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("reports the mail failure even when the signup rollback also fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createUser).mockReturnValue(user as never);
    vi.mocked(db.createEmailCode).mockReturnValue(challenge as never);
    vi.mocked(isEmailConfigured).mockReturnValue(true as never);
    vi.mocked(sendEmail).mockResolvedValue(false as never);
    vi.mocked(db.deleteUserAccount).mockImplementationOnce(() => {
      throw new Error("rollback failed");
    });

    expect(
      await errorCodeOf(signUp, { email: "user@example.com", password: "123456", agree: true }),
    ).toBe("emailDeliveryFailed");
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("treats non-string validator fields as empty values", async () => {
    expect(await errorCodeOf(signUp, null)).toBe("consentRequired");
    expect(await errorCodeOf(signUp, { agree: true, email: 1, password: 2, name: 3 })).toBe(
      "invalidEmail",
    );
    expect(await errorCodeOf(signIn, null)).toBe("invalidEmail");
    expect(await errorCodeOf(signIn, { email: "a@b.c", password: 5 })).toBe("passwordRequired");
    expect(await errorCodeOf(confirmEmailCode, null)).toBe("verificationExpired");
    expect(await errorCodeOf(confirmEmailCode, { challengeId: "a".repeat(48), code: 5 })).toBe(
      "invalidVerificationCode",
    );
    expect(await errorCodeOf(revokeSession, null)).toBe("invalidSession");
    expect(await errorCodeOf(updatePassword, { currentPassword: 5, password: 5 })).toBe(
      "passwordRequired",
    );
    expect(await errorCodeOf(updatePassword, { currentPassword: "old", password: 5 })).toBe(
      "passwordTooShort",
    );
    vi.mocked(db.currentSessionUser).mockReturnValue(null as never);
    expect(await errorCodeOf(updateDisplayName, null)).toBe("unauthorized");
    expect(await errorCodeOf(updateLocale, null)).toBe("invalidLocale");
    expect(await errorCodeOf(requestEmailChange, null)).toBe("invalidEmail");
    expect(await errorCodeOf(requestPasswordReset, null)).toBe("invalidEmail");
    expect(await errorCodeOf(checkPasswordReset, null)).toBe("invalidResetLink");
    expect(await errorCodeOf(resetPassword, null)).toBe("invalidResetLink");
    expect(await errorCodeOf(resetPassword, { token: "b".repeat(64), password: 5 })).toBe(
      "passwordTooShort",
    );
    expect(await errorCodeOf(deleteAccount, null)).toBe("passwordRequired");
  });
});
