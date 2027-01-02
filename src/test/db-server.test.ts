import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { nextRateDecision } from "@/lib/auth-rate";
import { PASSWORD_RESET_TTL_MS } from "@/lib/password-reset";

/**
 * Integration tests against a real throwaway SQLite file.
 *
 * The rest of the suite mocks `@/lib/db.server`; only a real database can prove
 * the SQL, migrations and constraints of the persistence layer actually work.
 * `ANYCONSTRUCTOR_DB_PATH` redirects the module away from `data/app.db`.
 */

const serverMock = vi.hoisted(() => {
  const cookies = new Map<string, string>();
  const headers = new Map<string, string>();
  const state: { ip: string | undefined } = { ip: "203.0.113.7" };
  return { cookies, headers, state };
});

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (name: string) => serverMock.cookies.get(name),
  setCookie: (name: string, value: string) => {
    serverMock.cookies.set(name, value);
  },
  deleteCookie: (name: string) => {
    serverMock.cookies.delete(name);
  },
  getRequestHeader: (name: string) => serverMock.headers.get(name),
  getRequestIP: () => serverMock.state.ip,
}));

const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-db-layer-"));
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");
// Deterministic encryption key: importing the SQLite layer also pulls in the
// secret cipher, which would otherwise generate data/.secret-key on disk.
process.env["ANYCONSTRUCTOR_SECRET_KEY"] = "db-layer-test-key";
process.env["ADMIN_EMAIL"] = "root@example.test";
process.env["ADMIN_PASSWORD"] = "admin-secret";
delete process.env["APP_BASE_URL"];

const db = await import("@/lib/db.server");

afterAll(() => {
  delete process.env["ANYCONSTRUCTOR_DB_PATH"];
  delete process.env["ANYCONSTRUCTOR_SECRET_KEY"];
  delete process.env["ADMIN_EMAIL"];
  delete process.env["ADMIN_PASSWORD"];
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL files locked while the module handle is open.
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  serverMock.cookies.clear();
  serverMock.headers.clear();
  serverMock.state.ip = "203.0.113.7";
});

let counter = 0;

function uniqueEmail(prefix = "user"): string {
  counter += 1;
  return `${prefix}-${counter}@example.test`;
}

function makeUser(displayName: string = "Test User") {
  return db.createUser(uniqueEmail(), "correct-horse-battery", displayName, "en");
}

function makeBot(userId: string, name = "Test Bot", platform = "telegram") {
  return db.createBot(userId, name, platform, { commands: [] });
}

function makeFlow(name: string) {
  return {
    commands: [
      {
        id: `cmd-${name}`,
        trigger: "command" as const,
        name,
        description: "",
        blocks: [{ id: `msg-${name}`, type: "message" as const, text: "hi" }],
      },
    ],
    init: [],
    layout: {},
    initPos: { c: 0, r: 0 },
  };
}

function hostingFor(
  bot: { id: string; user_id: string },
  overrides: Partial<Parameters<typeof db.saveBotHosting>[0]> = {},
): Parameters<typeof db.saveBotHosting>[0] {
  return {
    bot_id: bot.id,
    user_id: bot.user_id,
    status: "running",
    pid: 4242,
    started_at: new Date().toISOString(),
    stopped_at: null,
    last_error: null,
    version_id: null,
    desired_running: 1,
    restart_attempts: 0,
    mode: "polling",
    webhook_secret: null,
    webhook_port: null,
    restarts: 0,
    health_ok: 1,
    health_checked_at: null,
    health_error: null,
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("users, passwords and administrator directory", () => {
  it("creates users and checks passwords against stored hashes", () => {
    const user = makeUser("Alice");
    expect(db.findUserByEmail(user.email)?.id).toBe(user.id);
    expect(db.findUserByEmail(uniqueEmail("missing"))).toBeUndefined();

    expect(db.verifyUserPassword(user.id, "correct-horse-battery")).toBe(true);
    expect(db.verifyUserPassword(user.id, "wrong-password")).toBe(false);
    expect(db.verifyUserPassword("missing-user", "whatever")).toBe(false);

    const hash = db.hashPassword("secret");
    expect(db.verifyPassword("secret", hash)).toBe(true);
    expect(db.verifyPassword("other", hash)).toBe(false);
    // Corrupt stored values never throw on the sign-in path.
    expect(db.verifyPassword("secret", "garbage")).toBe(false);
    expect(db.verifyPassword("secret", "salt:not-hex")).toBe(false);
    expect(db.verifyPassword("secret", `salt:${"ab".repeat(63)}`)).toBe(false);
    expect(() => db.verifyPasswordDummy("secret")).not.toThrow();
    expect(() => db.verifyPasswordDummy("another")).not.toThrow();

    db.updateUserPassword(user.id, "new-secret");
    expect(db.verifyUserPassword(user.id, "new-secret")).toBe(true);
  });

  it("updates profile fields and reads users back", () => {
    const user = db.createUser(uniqueEmail("profile"), "password-123", null);
    expect(db.getUserById(user.id)).toMatchObject({ display_name: null, locale: null });

    db.updateUserName(user.id, "Renamed");
    db.updateUserLocale(user.id, "de");
    expect(db.getUserLocale(user.id)).toBe("de");
    expect(db.getUserById(user.id)).toMatchObject({
      id: user.id,
      display_name: "Renamed",
      locale: "de",
      is_admin: false,
    });
    expect(db.getUserById("missing")).toBeNull();
    expect(db.getUserLocale("missing")).toBeNull();
  });

  it("defaults bot crash emails to on and stores the user preference", () => {
    const user = db.createUser(uniqueEmail("notify"), "password-123", null);
    expect(db.getUserBotDownEmail(user.id)).toBe(true);
    db.updateUserBotDownEmail(user.id, false);
    expect(db.getUserBotDownEmail(user.id)).toBe(false);
    db.updateUserBotDownEmail(user.id, true);
    expect(db.getUserBotDownEmail(user.id)).toBe(true);
    expect(db.getUserBotDownEmail("missing")).toBe(true);
  });

  it("deletes accounts and reports missing ones", () => {
    const user = makeUser();
    db.deleteUserAccount(user.id);
    expect(db.findUserByEmail(user.email)).toBeUndefined();
    expect(() => db.deleteUserAccount(user.id)).toThrow(/appError:accountNotFound/);
  });

  it("issues single-use password reset tokens", () => {
    const user = makeUser();
    const first = db.createPasswordReset(user.id);
    const second = db.createPasswordReset(user.id);
    expect(db.findActivePasswordReset(first.token)).toBeNull();
    expect(db.findActivePasswordReset(second.token)).toMatchObject({ userId: user.id });
    expect(db.findActivePasswordReset("not-a-token")).toBeNull();

    serverMock.cookies.set("session", "old-session");
    expect(db.consumePasswordReset(second.token, "brand-new-password")).toBe(user.id);
    expect(db.verifyUserPassword(user.id, "brand-new-password")).toBe(true);
    expect(serverMock.cookies.has("session")).toBe(false);
    expect(db.consumePasswordReset(second.token, "again")).toBeNull();
  });

  it("expires password reset tokens after their lifetime", () => {
    const user = makeUser();
    const { token } = db.createPasswordReset(user.id);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + PASSWORD_RESET_TTL_MS + 1_000);
    expect(db.findActivePasswordReset(token)).toBeNull();
    expect(db.consumePasswordReset(token, "late-password")).toBeNull();
  });

  it("seeds the administrator and lists users with their counters", () => {
    const admin = db.findUserByEmail("root@example.test");
    expect(admin?.id).toBeTruthy();
    expect(db.getUserById(admin!.id)?.is_admin).toBe(true);

    const user = makeUser("Searchable Person");
    const bot = makeBot(user.id, "Admin Visible Bot");
    db.saveBotHosting(hostingFor(bot, { status: "running" }));

    const found = db.listAdminUsers("searchable", 10, 0);
    expect(found.map((row) => row.id)).toContain(user.id);
    expect(db.countAdminUsers("searchable")).toBeGreaterThanOrEqual(1);
    expect(db.getAdminUser(user.id)).toMatchObject({
      email: user.email,
      owned_bots: 1,
      hosted_bots: 1,
    });
    expect(db.getAdminUser("missing")).toBeNull();
    expect(db.listAdminUserBots(user.id)).toEqual([
      expect.objectContaining({ id: bot.id, hosting_status: "running", desired_running: 1 }),
    ]);

    // Hosted-bot allowance counts bots the account asked to keep running.
    expect(db.countUserHostedBots(user.id)).toBe(1);
    expect(db.countUserHostedBots(user.id, bot.id)).toBe(0);
    db.saveBotHosting(hostingFor(bot, { desired_running: 0 }));
    expect(db.countUserHostedBots(user.id)).toBe(0);

    // Administrators can never be blocked.
    expect(db.setUserBanned(admin!.id, true, "nope")).toBe(false);
    expect(db.setUserBanned(user.id, true, "spam")).toBe(true);
    expect(db.isUserBanned(user.id)).toBe(true);
    expect(db.getAdminUser(user.id)?.ban_reason).toBe("spam");
    expect(db.setUserBanned(user.id, false, null)).toBe(true);
    expect(db.isUserBanned(user.id)).toBe(false);

    expect(db.setUserBotQuota(user.id, 2)).toBe(true);
    expect(() => db.enforceBotQuota(user.id)).not.toThrow();
    expect(db.setUserBotQuota(user.id, 1)).toBe(true);
    expect(() => db.enforceBotQuota(user.id)).toThrow(/appError:botQuotaExceeded/);
    expect(db.setUserBotQuota("missing", 1)).toBe(false);
    expect(() => db.enforceBotQuota("missing")).toThrow(/appError:accountNotFound/);
  });
});

describe("email confirmation codes and address changes", () => {
  it("verifies, refreshes and burns sign-in codes", () => {
    const user = makeUser();
    const challenge = db.createEmailCode(user.id, "login");
    expect(db.verifyEmailCode(challenge.challengeId, "")).toBeNull();
    expect(db.verifyEmailCode("missing-challenge", challenge.code)).toBeNull();
    expect(db.verifyEmailCode(challenge.challengeId, "BADCOD")).toBeNull();
    expect(db.verifyEmailCode(challenge.challengeId, challenge.code)).toEqual({
      userId: user.id,
      purpose: "login",
    });
    expect(db.verifyEmailCode(challenge.challengeId, challenge.code)).toBeNull();

    const signup = db.createEmailCode(user.id, "signup");
    const refreshed = db.refreshEmailCode(signup.challengeId);
    expect(refreshed).toMatchObject({ userId: user.id });
    expect(db.verifyEmailCode(signup.challengeId, refreshed!.code)).toMatchObject({
      purpose: "signup",
    });
    expect(db.refreshEmailCode("missing-challenge")).toBeNull();
  });

  it("burns a challenge after too many wrong guesses", () => {
    const user = makeUser();
    const challenge = db.createEmailCode(user.id, "login");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(db.verifyEmailCode(challenge.challengeId, "WRONG1")).toBeNull();
    }
    expect(db.verifyEmailCode(challenge.challengeId, challenge.code)).toBeNull();
    expect(db.refreshEmailCode(challenge.challengeId)).toBeNull();
  });

  it("moves an account to a new address after the mailed code", () => {
    const user = makeUser();
    const newEmail = uniqueEmail("moved");
    const challenge = db.createEmailChange(user.id, newEmail);
    expect(db.confirmEmailChange(challenge.challengeId, "BADCOD")).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(db.confirmEmailChange(challenge.challengeId, challenge.code)).toEqual({
      ok: true,
      userId: user.id,
      oldEmail: user.email,
      newEmail,
    });
    expect(db.findUserByEmail(newEmail)?.id).toBe(user.id);
    expect(db.confirmEmailChange(challenge.challengeId, challenge.code)).toEqual({
      ok: false,
      reason: "invalid",
    });

    const secondEmail = uniqueEmail("moved-again");
    const next = db.createEmailChange(user.id, secondEmail);
    const refreshed = db.refreshEmailChangeCode(next.challengeId);
    expect(refreshed).toMatchObject({ userId: user.id, newEmail: secondEmail });
    expect(db.confirmEmailChange(next.challengeId, refreshed!.code)).toMatchObject({
      ok: true,
      newEmail: secondEmail,
    });
    expect(db.refreshEmailChangeCode("missing-challenge")).toBeNull();
  });

  it("refuses to move an account onto a taken address", () => {
    const first = makeUser();
    const second = makeUser();
    const challenge = db.createEmailChange(first.id, second.email);
    expect(db.confirmEmailChange(challenge.challengeId, challenge.code)).toEqual({
      ok: false,
      reason: "taken",
    });
    expect(db.findUserByEmail(first.email)?.id).toBe(first.id);
  });

  it("refuses to move a blocked account to a new address", () => {
    const user = makeUser();
    const target = uniqueEmail("banned-target");
    const challenge = db.createEmailChange(user.id, target);
    db.setUserBanned(user.id, true, "abuse");
    expect(db.confirmEmailChange(challenge.challengeId, challenge.code)).toEqual({
      ok: false,
      reason: "banned",
    });
    expect(db.findUserByEmail(user.email)?.id).toBe(user.id);
    expect(db.findUserByEmail(target)?.id).toBeUndefined();
  });

  it("derives the public base URL from config, headers and fallbacks", () => {
    vi.stubEnv("APP_BASE_URL", "https://bot.example.test/");
    expect(db.appBaseUrl()).toBe("https://bot.example.test");

    vi.stubEnv("APP_BASE_URL", "");
    serverMock.headers.set("host", "local.example.test:3000");
    serverMock.headers.set("x-forwarded-proto", "https, http");
    expect(db.appBaseUrl()).toBe("https://local.example.test:3000");

    serverMock.headers.delete("host");
    expect(db.appBaseUrl()).toBe("http://localhost:3000");

    vi.stubEnv("NODE_ENV", "production");
    expect(() => db.appBaseUrl()).toThrow(/APP_BASE_URL must be set/);
  });
});

describe("sessions", () => {
  it("creates, resolves, lists and revokes sessions", () => {
    const user = makeUser();
    serverMock.headers.set("user-agent", "agent".repeat(60));

    const token = db.createSession(user.id);
    db.setSessionCookie(token);
    expect(serverMock.cookies.get("session")).toBe(token);
    expect(db.currentSessionUser()).toMatchObject({ id: user.id, email: user.email });
    expect(db.sessionUserFromToken(token)).toMatchObject({ id: user.id });
    expect(db.sessionUserFromToken(null)).toBeNull();

    const sessions = db.listUserSessions(user.id);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ current: true, ip: "203.0.113.7" });
    expect(sessions[0]!.user_agent).toHaveLength(200);

    // A second resolve within the minute takes the "no touch needed" path.
    expect(db.sessionUserFromToken(token)?.id).toBe(user.id);

    expect(db.revokeSession(user.id, sessions[0]!.id)).toBe(true);
    expect(db.revokeSession(user.id, sessions[0]!.id)).toBe(false);
    expect(serverMock.cookies.has("session")).toBe(false);
  });

  it("drops the cookie when the current device is revoked", () => {
    const user = makeUser();
    const token = db.createSession(user.id);
    db.setSessionCookie(token);
    const current = db.listUserSessions(user.id)[0]!;
    expect(db.revokeSession(user.id, current.id)).toBe(true);
    expect(serverMock.cookies.has("session")).toBe(false);
  });

  it("ends other sessions, all sessions or the current one", () => {
    const user = makeUser();
    const older = db.createSession(user.id);
    const current = db.createSession(user.id);
    db.setSessionCookie(current);

    expect(db.destroyOtherSessions(user.id)).toBe(1);
    expect(db.sessionUserFromToken(older)).toBeNull();
    expect(db.sessionUserFromToken(current)?.id).toBe(user.id);

    serverMock.cookies.delete("session");
    expect(db.destroyOtherSessions(user.id)).toBe(1);
    expect(db.destroyAllSessions(user.id)).toBe(0);

    const fresh = db.createSession(user.id);
    db.setSessionCookie(fresh);
    db.destroyCurrentSession();
    expect(serverMock.cookies.has("session")).toBe(false);
    expect(db.sessionUserFromToken(fresh)).toBeNull();
    db.destroyCurrentSession();
  });

  it("rejects sessions of banned accounts", () => {
    const user = makeUser();
    const token = db.createSession(user.id);
    db.setUserBanned(user.id, true, "abuse");
    expect(db.sessionUserFromToken(token)).toBeNull();
  });

  it("clears the cookie only when the current session belongs to the user", () => {
    const user = makeUser();
    const token = db.createSession(user.id);
    db.setSessionCookie(token);
    expect(db.destroyAllSessions(user.id)).toBe(1);
    expect(serverMock.cookies.has("session")).toBe(false);

    const other = makeUser();
    const otherToken = db.createSession(other.id);
    db.setSessionCookie(otherToken);
    db.deleteUserAccount(other.id);
    expect(serverMock.cookies.has("session")).toBe(false);
  });

  it("keeps the administrator signed in when banning another account", () => {
    const admin = makeUser();
    const target = makeUser();
    const adminToken = db.createSession(admin.id);
    const targetToken = db.createSession(target.id);
    db.setSessionCookie(adminToken);

    expect(db.destroyAllSessions(target.id)).toBe(1);
    expect(db.sessionUserFromToken(targetToken)).toBeNull();
    expect(serverMock.cookies.get("session")).toBe(adminToken);
    expect(db.currentSessionUser()?.id).toBe(admin.id);

    db.deleteUserAccount(target.id);
    expect(serverMock.cookies.get("session")).toBe(adminToken);
    expect(db.currentSessionUser()?.id).toBe(admin.id);

    // Without a session cookie at all, deleting still succeeds.
    serverMock.cookies.clear();
    const third = makeUser();
    expect(() => db.deleteUserAccount(third.id)).not.toThrow();
  });
});

describe("mailbox", () => {
  it("creates, lists, marks and clears mails", () => {
    const user = makeUser();
    const first = db.createMail(user.id, "Hello", "Body", "general", null);
    const second = db.createMail(user.id, "Invite", "Join", "invite", JSON.stringify({ x: 1 }));
    expect(first.read).toBe(false);
    expect(db.listMails(user.id)).toHaveLength(2);
    expect(db.countUnreadMails(user.id)).toBe(2);

    db.markMailRead(user.id, first.id, true);
    expect(db.countUnreadMails(user.id)).toBe(1);
    db.markMailRead(user.id, first.id, false);
    expect(db.countUnreadMails(user.id)).toBe(2);

    db.markAllMailsRead(user.id);
    expect(db.countUnreadMails(user.id)).toBe(0);

    db.deleteMail(user.id, second.id);
    expect(db.listMails(user.id).map((mail) => mail.id)).toEqual([first.id]);
    db.clearMails(user.id);
    expect(db.listMails(user.id)).toEqual([]);
  });
});

describe("bots, versions and the audit trail", () => {
  it("creates, lists, renames, updates and deletes bots", () => {
    const owner = makeUser("Owner");
    const bot = db.createBot(owner.id, "My Bot", "discord");
    expect(bot).toMatchObject({ name: "My Bot", platform: "discord", role: "owner" });
    expect(db.listBots(owner.id).map((row) => row.id)).toContain(bot.id);
    expect(db.getBot(owner.id, bot.id)?.id).toBe(bot.id);
    expect(db.getBot(owner.id, "missing")).toBeNull();
    // The public widget runtime resolves a bot by id without a user session.
    expect(db.getBotForWidget(bot.id)?.id).toBe(bot.id);
    expect(db.getBotForWidget("missing")).toBeNull();
    expect(db.requireBotOwner(owner.id, bot.id).id).toBe(bot.id);
    expect(() => db.requireBotOwner(owner.id, "missing")).toThrow(/appError:botNotFound/);

    db.updateBotName(owner.id, bot.id, "Renamed");
    expect(db.getBot(owner.id, bot.id)?.name).toBe("Renamed");
    db.updateBotName(owner.id, bot.id, "Renamed");

    const firstStamp = db.updateBotFlow(owner.id, bot.id, makeFlow("start"));
    expect(db.getBot(owner.id, bot.id)?.flow.commands[0]?.name).toBe("start");
    expect(() =>
      db.updateBotFlow(owner.id, bot.id, makeFlow("other"), "2000-01-01T00:00:00.000Z"),
    ).toThrow(/appError:flowConflict/);
    const revision = db.getBot(owner.id, bot.id)!.updated_at;
    const secondStamp = db.updateBotFlow(owner.id, bot.id, makeFlow("next"), revision);
    expect(typeof firstStamp).toBe("string");
    expect(secondStamp >= revision).toBe(true);
  });

  it("resolves shared access and enforces capabilities", () => {
    const owner = makeUser("Owner");
    const editor = makeUser("Editor");
    const viewer = makeUser("Viewer");
    const outsider = makeUser("Outsider");
    const bot = makeBot(owner.id);

    db.addCollaborator(bot.id, editor.id, "editor", {
      host: true,
      secrets: false,
      invite: false,
      data: false,
      publish: false,
    });
    db.addCollaborator(bot.id, viewer.id, "viewer", {
      host: true,
      secrets: true,
      invite: true,
      data: true,
      publish: true,
    });
    expect(db.isCollaborator(bot.id, editor.id)).toBe(true);
    expect(db.isCollaborator(bot.id, outsider.id)).toBe(false);
    expect(db.getCollaboratorSettings(bot.id, editor.id)).toEqual({
      role: "editor",
      permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
    });
    expect(db.getCollaboratorSettings(bot.id, outsider.id)).toBeNull();

    expect(db.getBot(editor.id, bot.id)).toMatchObject({ role: "editor", shared: true });
    expect(db.getBot(viewer.id, bot.id)).toMatchObject({ role: "viewer" });
    expect(db.getBot(outsider.id, bot.id)).toBeNull();
    expect(db.listBots(editor.id).map((row) => row.id)).toContain(bot.id);
    expect(
      db
        .listCollaborators(bot.id)
        .map((row) => row.email)
        .sort(),
    ).toEqual([editor.email, viewer.email].sort());

    expect(db.requireBotCapability(editor.id, bot.id, "edit").role).toBe("editor");
    expect(db.requireBotCapability(editor.id, bot.id, "host").role).toBe("editor");
    expect(() => db.requireBotCapability(editor.id, bot.id, "secrets")).toThrow(
      /appError:permissionDenied/,
    );
    expect(() => db.requireBotCapability(viewer.id, bot.id, "edit")).toThrow(
      /appError:permissionDenied/,
    );
    expect(() => db.requireBotCapability(viewer.id, bot.id, "host")).toThrow(
      /appError:permissionDenied/,
    );
    expect(() => db.requireBotAccess(outsider.id, bot.id)).toThrow(/appError:botNotFound/);
    expect(() => db.requireBotOwner(editor.id, bot.id)).toThrow(/appError:ownerOnly/);

    const session = db.createSession(owner.id);
    db.setSessionCookie(session);
    expect(
      db.updateCollaboratorSettings(bot.id, editor.id, "viewer", {
        host: false,
        secrets: false,
        invite: false,
        data: false,
        publish: false,
      }),
    ).toBe(true);
    expect(db.isCollaborator(bot.id, editor.id)).toBe(true);
    expect(
      db.updateCollaboratorSettings(bot.id, outsider.id, "editor", {
        host: false,
        secrets: false,
        invite: false,
        data: false,
        publish: false,
      }),
    ).toBe(false);
    db.removeCollaborator(bot.id, editor.id);
    expect(db.isCollaborator(bot.id, editor.id)).toBe(false);

    db.removeCollaborator(bot.id, outsider.id);
    expect(db.deleteBot(owner.id, bot.id)).toBeUndefined();
  });

  it("gates bot data reads and template publishing with their own grants", () => {
    const owner = makeUser("Grant Owner");
    const editor = makeUser("Grant Editor");
    const bot = makeBot(owner.id);
    db.addCollaborator(bot.id, editor.id, "editor", {
      host: false,
      secrets: false,
      invite: false,
      data: false,
      publish: true,
    });

    // Publishing is granted, reading the bot database is not.
    expect(db.requireBotCapability(editor.id, bot.id, "publish").role).toBe("editor");
    expect(() => db.requireBotCapability(editor.id, bot.id, "data")).toThrow(
      /appError:permissionDenied/,
    );

    db.updateCollaboratorSettings(bot.id, editor.id, "editor", {
      host: false,
      secrets: false,
      invite: false,
      data: true,
      publish: false,
    });
    expect(db.getCollaboratorSettings(bot.id, editor.id)?.permissions).toEqual({
      host: false,
      secrets: false,
      invite: false,
      data: true,
      publish: false,
    });
    expect(db.requireBotCapability(editor.id, bot.id, "data").role).toBe("editor");
    expect(() => db.requireBotCapability(editor.id, bot.id, "publish")).toThrow(
      /appError:permissionDenied/,
    );
  });

  it("stores named flow versions with author names", () => {
    const owner = makeUser("Version Author");
    const bot = makeBot(owner.id);
    const version = db.createBotVersion(bot.id, "v1", makeFlow("hello"), owner.id);
    const anonymous = db.createBotVersion(bot.id, "v2", makeFlow("bye"), null);
    const versions = db.listBotVersions(bot.id);
    expect(versions).toHaveLength(2);
    expect(versions.map((row) => row.name).sort()).toEqual(["v1", "v2"]);

    expect(db.getBotVersion(bot.id, version.id)).toMatchObject({
      id: version.id,
      name: "v1",
      author: "Version Author",
    });
    expect(db.getBotVersion(bot.id, anonymous.id)?.author).toBeNull();
    expect(db.getBotVersion(bot.id, "missing")).toBeNull();
    expect(db.getBotVersionName(bot.id, version.id)).toBe("v1");
    expect(db.getBotVersionName(bot.id, "missing")).toBeNull();
  });

  it("records audit entries and parses their metadata", () => {
    const owner = makeUser("Auditor");
    const bot = makeBot(owner.id);
    db.updateBotName(owner.id, bot.id, "Audited");
    db.updateBotFlow(owner.id, bot.id, makeFlow("changed"));
    db.logBotAudit(bot.id, owner.id, "secret_saved", "TOKEN", { changed: true });

    const entries = db.listBotAudit(bot.id);
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries[0]?.actor_name).toBe("Auditor");
    const secretEntry = entries.find((entry) => entry.action === "secret_saved");
    expect(secretEntry?.meta).toEqual({ changed: true });
    expect(entries.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["bot_renamed", "flow_updated", "secret_saved"]),
    );
    expect(db.listBotAudit(bot.id, 1)).toHaveLength(1);
  });

  it("stores sandbox command runs in the journal only for users with access", () => {
    const owner = makeUser("Runner");
    const outsider = makeUser("Outsider");
    const bot = makeBot(owner.id);
    db.recordSimulationRun(owner.id, bot.id, "  /start  ");
    const entry = db.listBotAudit(bot.id).find((row) => row.action === "simulation_run");
    expect(entry).toMatchObject({ actor_id: owner.id, subject: "/start" });
    expect(() => db.recordSimulationRun(outsider.id, bot.id, "/start")).toThrow(
      /appError:forbidden|appError:botNotFound/,
    );
  });
});

describe("templates and moderation", () => {
  it("saves private and public templates and counts their commands", () => {
    const user = makeUser("Template Author");
    const privateTemplate = db.createUserTemplate(
      user.id,
      "Private",
      "telegram",
      makeFlow("cmd"),
      "private",
      "Only me",
      ["one"],
    );
    expect(privateTemplate).toMatchObject({
      visibility: "private",
      status: "approved",
      commandCount: 1,
      features: ["one"],
    });
    expect(db.listUserTemplates(user.id)).toHaveLength(1);
    expect(db.countUserTemplates(user.id)).toBe(1);
    expect(db.getUserTemplate(user.id, privateTemplate.id)).toMatchObject({
      name: "Private",
      description: "Only me",
    });
    expect(db.getUserTemplate("missing", privateTemplate.id)).toBeNull();

    const publicTemplate = db.createUserTemplate(
      user.id,
      "Public",
      "telegram",
      makeFlow("public_cmd"),
      "public",
    );
    expect(publicTemplate.status).toBe("pending");
    expect(db.listPublicTemplates()).toEqual([]);
    expect(db.getPublicTemplate(publicTemplate.id)).toBeNull();

    expect(db.countPendingTemplates()).toBe(1);
    expect(db.listTemplatesForReview().map((row) => row.id)).toContain(publicTemplate.id);
    expect(db.listTemplatesForReview()[0]?.commands[0]?.name).toBe("public_cmd");

    expect(db.setTemplateStatus(publicTemplate.id, "approved")).toBe(true);
    expect(db.listPublicTemplates().map((row) => row.id)).toEqual([publicTemplate.id]);
    expect(db.getPublicTemplate(publicTemplate.id)).toMatchObject({ name: "Public" });
    // The public page shows who published the template.
    expect(db.getPublicTemplate(publicTemplate.id)?.author).toBe("Template Author");
    expect(db.getUserTemplate(user.id, privateTemplate.id)?.author).toBe("Template Author");

    const rejected = db.createUserTemplate(
      user.id,
      "Rejected",
      "telegram",
      makeFlow("reject"),
      "public",
    );
    expect(db.setTemplateStatus(rejected.id, "rejected")).toBe(true);
    expect(db.listPublicTemplates().map((row) => row.id)).not.toContain(rejected.id);
    expect(db.setTemplateStatus("missing", "approved")).toBe(false);

    expect(db.deleteUserTemplate(user.id, rejected.id)).toBe(true);
    expect(db.deleteUserTemplate(user.id, rejected.id)).toBe(false);
  });

  it("falls back to the e-mail when the template author has no display name", () => {
    const author = makeUser("");
    const template = db.createUserTemplate(
      author.id,
      "Nameless",
      "telegram",
      makeFlow("cmd"),
      "public",
    );
    expect(db.setTemplateStatus(template.id, "approved")).toBe(true);
    expect(db.getPublicTemplate(template.id)?.author).toBe(author.email);
  });

  it("updates a saved template and re-enters moderation when public", () => {
    const owner = makeUser("Template Owner");
    const other = makeUser("Template Other");
    const created = db.createUserTemplate(
      owner.id,
      "Original",
      "telegram",
      makeFlow("cmd"),
      "private",
      "Old description",
      ["old"],
    );

    expect(
      db.updateUserTemplate(other.id, created.id, {
        name: "Hacked",
        description: "",
        visibility: "private",
      }),
    ).toBeNull();
    expect(
      db.updateUserTemplate(owner.id, "missing", {
        name: "Missing",
        description: "",
        visibility: "private",
      }),
    ).toBeNull();

    expect(
      db.updateUserTemplate(owner.id, created.id, {
        name: "Renamed",
        description: "New description",
        visibility: "private",
      }),
    ).toMatchObject({
      id: created.id,
      name: "Renamed",
      description: "New description",
      features: ["old"],
      visibility: "private",
      status: "approved",
    });
    expect(db.getUserTemplate(owner.id, created.id)).toMatchObject({
      name: "Renamed",
      description: "New description",
      features: ["old"],
    });

    expect(
      db.updateUserTemplate(owner.id, created.id, {
        name: "Renamed",
        description: "Public description",
        features: ["new"],
        visibility: "public",
      }),
    ).toMatchObject({ visibility: "public", status: "pending", features: ["new"] });
    expect(db.listPublicTemplates().map((row) => row.id)).not.toContain(created.id);
    expect(db.setTemplateStatus(created.id, "approved")).toBe(true);
    expect(db.listPublicTemplates().map((row) => row.id)).toContain(created.id);

    // Editing an approved public template sends it back to moderation.
    expect(
      db.updateUserTemplate(owner.id, created.id, {
        name: "Renamed again",
        description: "Public description",
        visibility: "public",
      }),
    ).toMatchObject({ name: "Renamed again", status: "pending", features: ["new"] });
    expect(db.listPublicTemplates().map((row) => row.id)).not.toContain(created.id);

    expect(
      db.updateUserTemplate(owner.id, created.id, {
        name: "Private again",
        description: "",
        visibility: "private",
      }),
    ).toMatchObject({ visibility: "private", status: "approved" });
  });

  it("stores one rating and review per user and aggregates them", () => {
    const author = makeUser("Author");
    const alice = makeUser("Alice");
    const bob = makeUser("Bob");
    const template = db.createUserTemplate(
      author.id,
      "Reviewed",
      "telegram",
      makeFlow("rev"),
      "public",
    );
    db.setTemplateStatus(template.id, "approved");
    const templateId = template.id;

    expect(db.listTemplateReviews(templateId)).toEqual({ average: 0, count: 0, reviews: [] });
    expect(db.templateRatingSummaries()[templateId]).toBeUndefined();

    db.upsertTemplateReview(alice.id, templateId, 5, "Great");
    db.upsertTemplateReview(bob.id, templateId, 2, "");
    const listed = db.listTemplateReviews(templateId, alice.id);
    expect(listed.average).toBe(3.5);
    expect(listed.count).toBe(2);
    expect(listed.reviews.map((review) => review.rating).sort()).toEqual([2, 5]);
    expect(listed.reviews.find((review) => review.authorName === "Alice")?.mine).toBe(true);
    expect(listed.reviews.find((review) => review.authorName === "Bob")?.mine).toBe(false);
    expect(db.templateRatingSummaries()[templateId]).toEqual({ average: 3.5, count: 2 });
    expect(db.listPublicTemplates().find((row) => row.id === templateId)).toMatchObject({
      rating: 3.5,
      ratingCount: 2,
    });

    // A second submission from the same user replaces the first one.
    db.upsertTemplateReview(alice.id, templateId, 1, "Changed");
    const updated = db.listTemplateReviews(templateId);
    expect(updated.count).toBe(2);
    expect(updated.average).toBe(1.5);
    expect(updated.reviews.find((review) => review.authorName === "Alice")).toMatchObject({
      rating: 1,
      comment: "Changed",
    });

    expect(db.deleteTemplateReview(bob.id, templateId)).toBe(true);
    expect(db.deleteTemplateReview(bob.id, templateId)).toBe(false);
    expect(db.listTemplateReviews(templateId).count).toBe(1);

    db.deleteUserTemplate(author.id, templateId);
    expect(db.listTemplateReviews(templateId).count).toBe(0);
  });

  it("lists every review for administrators and deletes any by id", () => {
    const alice = makeUser("Alice");
    const bob = makeUser("Bob");
    const template = db.createUserTemplate(
      alice.id,
      "Admin reviewed",
      "telegram",
      makeFlow("adminrev"),
      "public",
    );
    db.setTemplateStatus(template.id, "approved");
    db.upsertTemplateReview(alice.id, template.id, 5, "Public name");
    db.upsertTemplateReview(bob.id, "builtin:quiz", 3, "Builtin review");

    const all = db.listTemplateReviewsForAdmin();
    const custom = all.find((item) => item.templateId === template.id);
    const builtin = all.find((item) => item.templateId === "builtin:quiz");
    expect(custom).toMatchObject({
      templateName: "Admin reviewed",
      authorEmail: alice.email,
      authorName: "Alice",
      rating: 5,
      comment: "Public name",
    });
    expect(builtin).toMatchObject({
      templateName: null,
      authorEmail: bob.email,
      rating: 3,
      comment: "Builtin review",
    });

    expect(db.deleteTemplateReviewById(custom!.id)).toBe(true);
    expect(db.deleteTemplateReviewById(custom!.id)).toBe(false);
    expect(db.listTemplateReviewsForAdmin().map((item) => item.id)).not.toContain(custom!.id);
  });
});

describe("collaborator invites", () => {
  it("creates, finds, accepts and cancels invites", () => {
    const owner = makeUser("Inviter");
    const invited = makeUser("Invited");
    const bot = makeBot(owner.id);
    const options = {
      role: "editor" as const,
      permissions: { host: true, secrets: false, invite: false, data: true, publish: true },
      ttlDays: 7,
    };
    const { token } = db.createInvite(bot.id, invited.email, owner.id, options);
    expect(db.findInviteByToken(token)).toMatchObject({
      bot_id: bot.id,
      botName: bot.name,
      inviterName: "Inviter",
      email: invited.email,
      accepted: false,
      role: "editor",
    });
    expect(db.findPendingInvite(bot.id, invited.email)?.token).toBe(token);
    expect(db.findPendingInvite(bot.id, uniqueEmail("nobody"))).toBeNull();
    expect(db.pendingInvitesForEmail(invited.email).map((row) => row.bot_id)).toContain(bot.id);
    expect(db.listPendingInvites(bot.id).map((row) => row.email)).toContain(invited.email);
    expect(db.isInviteExpiredByToken(token)).toBe(false);

    const mail = db.createMail(invited.id, "Invite", "Join", "invite", JSON.stringify({ token }));
    expect(db.acceptInvite(token, invited.id)).toEqual({ botId: bot.id });
    expect(db.isCollaborator(bot.id, invited.id)).toBe(true);
    // The new data/publish grants survive the invite round trip.
    expect(db.getCollaboratorSettings(bot.id, invited.id)?.permissions).toMatchObject({
      data: true,
      publish: true,
    });
    expect(db.findInviteByToken(token)?.accepted).toBe(true);
    expect(db.acceptInvite(token, invited.id)).toEqual({ botId: bot.id });
    expect(db.listMails(invited.id).find((row) => row.id === mail.id)?.read).toBe(true);

    const cancelTarget = makeUser("Second Invited");
    const second = db.createInvite(bot.id, cancelTarget.email, owner.id, options);
    const cancelMail = db.createMail(
      cancelTarget.id,
      "Second invite",
      "Join",
      "invite",
      JSON.stringify({ token: second.token }),
    );
    db.setSessionCookie(db.createSession(owner.id));
    expect(db.cancelInvite(bot.id, "missing")).toBe(false);
    const pending = db.listPendingInvites(bot.id).find((row) => row.email === cancelTarget.email);
    expect(pending).toBeTruthy();
    expect(db.cancelInvite(bot.id, pending!.id)).toBe(true);
    expect(db.listMails(cancelTarget.id).map((row) => row.id)).not.toContain(cancelMail.id);
  });

  it("drops expired invites and refuses to accept them", () => {
    const owner = makeUser("Inviter");
    const invited = makeUser("Invited");
    const bot = makeBot(owner.id);
    const { token } = db.createInvite(bot.id, invited.email, owner.id, {
      role: "viewer",
      permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
      ttlDays: -1,
    });
    expect(db.isInviteExpiredByToken(token)).toBe(true);
    expect(db.isInviteExpired("not-a-date")).toBe(true);
    expect(db.inviteExpiry("not-a-date")).toMatch(/Z$/);
    expect(db.findInviteByToken(token)).toBeNull();
    expect(db.findPendingInvite(bot.id, invited.email)).toBeNull();
    expect(db.pendingInvitesForEmail(invited.email)).toEqual([]);
    expect(() => db.acceptInvite(token, invited.id)).toThrow(/appError:inviteExpired/);
    expect(db.listPendingInvites(bot.id)).toEqual([]);
  });

  it("deletes and marks invite mails by token, ignoring corrupt metadata", () => {
    const user = makeUser();
    const token = "token-123";
    const matching = db.createMail(user.id, "Invite", "body", "invite", JSON.stringify({ token }));
    const corrupt = db.createMail(user.id, "Corrupt", "body", "invite", "{not-json");
    db.createMail(user.id, "Other", "body", "invite", JSON.stringify({ token: "other" }));

    db.markInviteMailsRead(user.id, token);
    expect(db.listMails(user.id).find((row) => row.id === matching.id)?.read).toBe(true);

    db.deleteInviteMails(user.id, token);
    const left = db.listMails(user.id).map((row) => row.id);
    expect(left).not.toContain(matching.id);
    expect(left).toContain(corrupt.id);
  });
});

describe("team chat", () => {
  it("lists partners and filters team, note and direct messages", () => {
    const owner = makeUser("Owner");
    const member = makeUser("Member");
    const outsider = makeUser("Outsider");
    const bot = makeBot(owner.id);
    db.addCollaborator(bot.id, member.id, "editor");

    expect(db.listChatPartners(bot.id, owner.id).map((row) => row.id)).toEqual([member.id]);
    expect(db.listChatPartners(bot.id, member.id).map((row) => row.id)).toEqual([owner.id]);
    expect(db.hasBotAccess(bot.id, owner.id)).toBe(true);
    expect(db.hasBotAccess(bot.id, member.id)).toBe(true);
    expect(db.hasBotAccess(bot.id, outsider.id)).toBe(false);

    const team = db.createChatMessage(bot.id, owner.id, "team", null, "hello team");
    expect(team).toMatchObject({ kind: "team", author_name: "Owner", body: "hello team" });
    db.createChatMessage(bot.id, member.id, "note", null, "private note");
    db.createChatMessage(bot.id, owner.id, "direct", member.id, "dm from owner");
    db.createChatMessage(bot.id, member.id, "direct", owner.id, "dm from member");

    expect(db.listChatMessages(bot.id, owner.id, "team").map((row) => row.id)).toEqual([team.id]);
    expect(db.listChatMessages(bot.id, member.id, "note")).toHaveLength(1);
    expect(db.listChatMessages(bot.id, member.id, "note", undefined, 1)).toHaveLength(1);
    expect(db.listChatMessages(bot.id, member.id, "direct", owner.id)).toHaveLength(2);
    expect(db.listChatMessages(bot.id, member.id, "direct")).toHaveLength(0);
  });

  it("returns the newest page of messages oldest-first", () => {
    const owner = makeUser("Owner");
    const bot = makeBot(owner.id);
    const first = db.createChatMessage(bot.id, owner.id, "team", null, "one");
    const second = db.createChatMessage(bot.id, owner.id, "team", null, "two");
    const third = db.createChatMessage(bot.id, owner.id, "team", null, "three");

    const page = db.listChatMessages(bot.id, owner.id, "team", undefined, 2);
    expect(page.map((row) => row.body)).toEqual(["two", "three"]);
    expect(page.map((row) => row.id)).toEqual([second.id, third.id]);
    expect(db.listChatMessages(bot.id, owner.id, "team")).toHaveLength(3);
    expect(first.body).toBe("one");
  });

  it("deletes only messages the caller authored", () => {
    const owner = makeUser("Owner");
    const member = makeUser("Member");
    const bot = makeBot(owner.id);
    db.addCollaborator(bot.id, member.id, "editor");
    const mine = db.createChatMessage(bot.id, owner.id, "team", null, "mine");
    const theirs = db.createChatMessage(bot.id, member.id, "team", null, "theirs");

    expect(db.deleteChatMessage(member.id, mine.id)).toBeNull();
    expect(db.listChatMessages(bot.id, owner.id, "team")).toHaveLength(2);

    expect(db.deleteChatMessage(owner.id, mine.id)).toEqual({
      id: mine.id,
      bot_id: bot.id,
      kind: "team",
      author_id: owner.id,
      recipient_id: null,
    });
    expect(db.listChatMessages(bot.id, owner.id, "team").map((row) => row.id)).toEqual([theirs.id]);
    expect(db.deleteChatMessage(owner.id, theirs.id)).toBeNull();
  });
});

describe("rate limiting and secrets", () => {
  it("persists rate-limit windows and guards with coded errors", () => {
    serverMock.state.ip = "198.51.100.4";
    expect(db.clientIp()).toBe("198.51.100.4");
    serverMock.state.ip = undefined;
    expect(db.clientIp()).toBe("unknown");

    db.clearRateLimit("login");
    const rule = { max: 1, windowMs: 10_000 };
    expect(db.applyRateLimit("login", (state, now) => nextRateDecision(state, now, rule))).toEqual({
      blocked: false,
      retryAfterMs: 0,
    });
    const blocked = db.applyRateLimit("login", (state, now) => nextRateDecision(state, now, rule));
    expect(blocked.blocked).toBe(true);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    const forced = db.applyRateLimit("custom", () => ({
      state: { attempts: 3, windowStart: Date.now() },
      blocked: true,
      retryAfterMs: 1_234,
    }));
    expect(forced).toEqual({ blocked: true, retryAfterMs: 1_234 });

    db.enforceRateLimit("enforce", rule);
    expect(() => db.enforceRateLimit("enforce", rule)).toThrow(/appError:rateLimited:10/);
    db.enforceRateLimit("enforce-custom", rule, "customLimit");
    expect(() => db.enforceRateLimit("enforce-custom", rule, "customLimit")).toThrow(
      /appError:customLimit/,
    );
  });

  it("stores encrypted secrets and never exposes them in metadata", () => {
    const owner = makeUser();
    const bot = makeBot(owner.id);
    db.setSessionCookie(db.createSession(owner.id));

    expect(db.listBotSecrets(bot.id)).toEqual([]);
    expect(db.countBotSecrets(bot.id)).toBe(0);
    expect(db.upsertBotSecret(bot.id, "TOKEN", "first-value")).toEqual({ created: true });
    expect(db.upsertBotSecret(bot.id, "TOKEN", "second-value")).toEqual({ created: false });
    expect(db.countBotSecrets(bot.id)).toBe(1);
    expect(db.listBotSecrets(bot.id)[0]).toMatchObject({ name: "TOKEN" });
    expect(db.listBotSecrets(bot.id)[0]).not.toHaveProperty("value_enc");

    expect(db.getBotSecretValues(bot.id, [])).toEqual({});
    expect(db.getBotSecretValues(bot.id, ["TOKEN", "TOKEN"])).toEqual({ TOKEN: "second-value" });
    expect(db.getBotSecretValues(bot.id, ["MISSING"])).toEqual({});

    expect(db.deleteBotSecret(bot.id, "TOKEN")).toBe(true);
    expect(db.deleteBotSecret(bot.id, "TOKEN")).toBe(false);
    expect(db.listBotAudit(bot.id).map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["secret_saved", "secret_deleted"]),
    );
  });
});

describe("AI history, hosting state, settings and logs", () => {
  it("keeps a bounded AI conversation per bot and user", () => {
    const user = makeUser();
    const other = makeUser();
    const bot = makeBot(user.id);
    const first = db.addAiMessage(bot.id, user.id, "user", "hello");
    db.addAiMessage(bot.id, user.id, "assistant", "hi there");
    db.addAiMessage(bot.id, other.id, "user", "other user");

    const history = db.listAiMessages(bot.id, user.id);
    expect(history).toHaveLength(2);
    expect(history.map((row) => row.content)).toEqual(
      expect.arrayContaining(["hello", "hi there"]),
    );
    expect(history.map((row) => row.id)).toContain(first.id);
    expect(db.listAiMessages(bot.id, user.id, 1)).toHaveLength(1);
    expect(db.listAiMessages(bot.id, user.id, -5)).toHaveLength(1);
    expect(db.listAiMessages(bot.id, other.id)).toHaveLength(1);
  });

  it("persists hosting rows, alerts and log tails", () => {
    const owner = makeUser("Host");
    const bot = makeBot(owner.id);
    const record = hostingFor(bot, { status: "starting", desired_running: 0 });
    db.saveBotHosting(record);
    expect(db.getBotHosting(bot.id)).toMatchObject({ status: "starting", pid: 4242 });
    expect(db.getBotHosting("missing")).toBeNull();
    expect(db.listBotHostings().map((row) => row.bot_id)).toContain(bot.id);

    db.appendBotHostingLogs(bot.id, "run-1", []);
    db.appendBotHostingLogs(bot.id, "run-1", ["first", "second", "x".repeat(5_000)]);
    db.pruneBotHostingLogs(bot.id, 2);
    expect(db.readBotHostingLogTail(bot.id, 6_000)).toContain("second");
    expect(db.readBotHostingLogTail(bot.id, 10)).toHaveLength(10);

    db.addBotHostingAlert({
      botId: bot.id,
      userId: owner.id,
      kind: "down",
      severity: "error",
      message: `alert ${"x".repeat(5_000)}`,
    });
    db.addBotHostingAlert({
      botId: bot.id,
      userId: owner.id,
      kind: "recovered",
      severity: "info",
      message: "back up",
    });
    expect(db.listBotHostingAlerts(bot.id)).toHaveLength(2);
    expect(db.listBotHostingAlerts(bot.id, 0)).toHaveLength(1);
    expect(db.listRecentHostingAlerts()[0]).toMatchObject({
      bot_name: bot.name,
      user_email: owner.email,
    });
    expect(db.listBotHostingOverview().find((row) => row.bot_id === bot.id)).toMatchObject({
      bot_name: bot.name,
      user_email: owner.email,
      log_rows: 2,
    });

    db.saveBotHosting(hostingFor(bot, { status: "stopped", pid: null, desired_running: 0 }));
    expect(db.getBotHosting(bot.id)?.status).toBe("stopped");

    db.deleteBotHostingLogs(bot.id);
    expect(db.readBotHostingLogTail(bot.id, 100)).toBe("");
    db.deleteBotHosting(bot.id);
    expect(db.getBotHosting(bot.id)).toBeNull();
  });

  it("reads and overwrites application settings", () => {
    expect(db.getAppSetting("missing")).toBeNull();
    db.saveAppSetting("hosting.mode", "polling", "2026-01-01T00:00:00.000Z");
    expect(db.getAppSetting("hosting.mode")).toBe("polling");
    db.saveAppSetting("hosting.mode", "webhook", "2026-01-02T00:00:00.000Z");
    expect(db.getAppSetting("hosting.mode")).toBe("webhook");
  });
});

describe("resilience guards and transaction rollbacks", () => {
  const rawDb = () => new DatabaseSync(path.join(dir, "app.db"));
  const challengeHash = (challengeId: string) =>
    createHash("sha256").update(challengeId).digest("hex");

  function withTrigger(createSql: string, dropSql: string, run: () => void) {
    const raw = rawDb();
    raw.exec(createSql);
    try {
      run();
    } finally {
      raw.exec(dropSql);
      raw.close();
    }
  }

  it("probes the database and survives corrupt stored payloads", () => {
    expect(() => db.pingDatabase()).not.toThrow();

    const owner = makeUser("Corrupt Rows");
    const bot = makeBot(owner.id);
    const raw = rawDb();
    try {
      raw.prepare("UPDATE bots SET flow = ? WHERE id = ?").run("{not-json", bot.id);
      // A corrupted flow must not break access checks or bot deletion.
      expect(db.getBot(owner.id, bot.id)?.flow.commands).toEqual([]);
      expect(db.requireBotOwner(owner.id, bot.id).id).toBe(bot.id);

      raw
        .prepare(
          "INSERT INTO bot_versions (id, bot_id, name, flow, created_by, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
        )
        .run("bad-version", bot.id, "Broken", "{not-json", new Date().toISOString());
      expect(db.getBotVersion(bot.id, "bad-version")?.flow).toBeNull();

      raw
        .prepare(
          "INSERT INTO bot_audit_log (id, bot_id, actor_id, action, subject, meta, created_at) VALUES (?, ?, NULL, ?, NULL, ?, ?)",
        )
        .run("bad-audit", bot.id, "flow_updated", "{not-json", new Date().toISOString());
      expect(db.listBotAudit(bot.id).find((row) => row.id === "bad-audit")?.meta).toBeNull();

      const template = db.createUserTemplate(
        owner.id,
        "Corrupt Template",
        "telegram",
        makeFlow("tpl"),
        "private",
      );
      raw
        .prepare("UPDATE bot_templates SET features = '', flow = ? WHERE id = ?")
        .run("{not-json", template.id);
      const saved = db.listUserTemplates(owner.id).find((row) => row.id === template.id);
      expect(saved).toMatchObject({ features: [], commandCount: 0 });

      raw
        .prepare("UPDATE bot_templates SET features = ? WHERE id = ?")
        .run("{not-json", template.id);
      expect(
        db.listUserTemplates(owner.id).find((row) => row.id === template.id)?.features,
      ).toEqual([]);
    } finally {
      raw.close();
    }
  });

  it("rejects email challenges with corrupt expiry, owner or attempt rows", () => {
    const user = makeUser();
    const raw = rawDb();
    raw.exec("PRAGMA foreign_keys = OFF");
    const insertCode = raw.prepare(
      `INSERT INTO email_codes
         (id, user_id, challenge_hash, code_hash, purpose, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'login', ?, ?, ?)`,
    );
    const insertChange = raw.prepare(
      `INSERT INTO email_changes
         (id, user_id, challenge_hash, code_hash, new_email, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    try {
      const badExpiry = "bad-expiry-challenge";
      insertCode.run(
        "bad-code-expiry",
        user.id,
        challengeHash(badExpiry),
        db.hashPassword("123456"),
        0,
        "not-a-date",
        new Date().toISOString(),
      );
      expect(db.verifyEmailCode(badExpiry, "123456")).toBeNull();

      const badChangeExpiry = "bad-change-expiry-challenge";
      insertChange.run(
        "bad-change-expiry",
        user.id,
        challengeHash(badChangeExpiry),
        db.hashPassword("123456"),
        uniqueEmail("corrupt-target"),
        0,
        "not-a-date",
        new Date().toISOString(),
      );
      expect(db.confirmEmailChange(badChangeExpiry, "123456")).toEqual({
        ok: false,
        reason: "invalid",
      });

      const burnt = "burnt-challenge";
      insertChange.run(
        "burnt-change",
        user.id,
        challengeHash(burnt),
        db.hashPassword("123456"),
        uniqueEmail("burnt-target-2"),
        99,
        new Date(Date.now() + 60_000).toISOString(),
        new Date().toISOString(),
      );
      expect(db.confirmEmailChange(burnt, "123456")).toEqual({
        ok: false,
        reason: "invalid",
      });

      const orphanCode = "orphan-challenge";
      insertChange.run(
        "orphan-change",
        "missing-user",
        challengeHash(orphanCode),
        db.hashPassword("123456"),
        uniqueEmail("orphan-target"),
        0,
        new Date(Date.now() + 60_000).toISOString(),
        new Date().toISOString(),
      );
      expect(db.confirmEmailChange(orphanCode, "123456")).toEqual({
        ok: false,
        reason: "invalid",
      });
    } finally {
      raw.close();
    }
  });

  it("refreshes stale sessions, sorts several bots and falls back to legacy invite expiry", () => {
    const user = makeUser("Session Touch");
    const token = db.createSession(user.id);
    const raw = rawDb();
    try {
      raw.prepare("UPDATE sessions SET last_seen = NULL WHERE user_id = ?").run(user.id);
      expect(db.sessionUserFromToken(token)?.id).toBe(user.id);
      expect(db.sessionUserFromToken(null)).toBeNull();

      makeBot(user.id, "Older Bot");
      makeBot(user.id, "Newer Bot");
      expect(db.listBots(user.id)).toHaveLength(2);

      const owner = makeUser("Legacy Inviter");
      const bot = makeBot(owner.id);
      raw
        .prepare(
          `INSERT INTO bot_invites
             (id, token, bot_id, email, invited_by, created_at, expires_at,
              role, can_host, can_secrets, can_invite)
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'editor', 0, 0, 0)`,
        )
        .run(
          "legacy-invite",
          "legacy-token",
          bot.id,
          uniqueEmail("legacy"),
          owner.id,
          new Date().toISOString(),
        );
      expect(db.findInviteByToken("legacy-token")).toMatchObject({ token: "legacy-token" });
      expect(db.isInviteExpiredByToken("legacy-token")).toBe(false);
      expect(db.acceptInvite("missing-token", owner.id)).toBeNull();
    } finally {
      raw.close();
    }
  });

  it("rolls back password reset, email change, invite and log transactions on failure", () => {
    const user = makeUser();
    db.createSession(user.id);
    const reset = db.createPasswordReset(user.id);
    withTrigger(
      "CREATE TRIGGER fail_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'boom'); END;",
      "DROP TRIGGER fail_session_delete;",
      () => {
        expect(() => db.consumePasswordReset(reset.token, "new-password")).toThrow(/boom/);
      },
    );
    // The failed transaction left the reset token usable.
    expect(db.consumePasswordReset(reset.token, "new-password")).toBe(user.id);

    const change = db.createEmailChange(user.id, uniqueEmail("rollback"));
    withTrigger(
      "CREATE TRIGGER fail_user_update BEFORE UPDATE ON users BEGIN SELECT RAISE(ABORT, 'boom'); END;",
      "DROP TRIGGER fail_user_update;",
      () => {
        expect(() => db.confirmEmailChange(change.challengeId, change.code)).toThrow(/boom/);
      },
    );

    const owner = makeUser("Rollback Owner");
    const invited = makeUser("Rollback Invited");
    const bot = makeBot(owner.id);
    const invite = db.createInvite(bot.id, invited.email, owner.id, {
      role: "editor",
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
      ttlDays: 7,
    });
    withTrigger(
      "CREATE TRIGGER fail_collaborator_insert BEFORE INSERT ON bot_collaborators BEGIN SELECT RAISE(ABORT, 'boom'); END;",
      "DROP TRIGGER fail_collaborator_insert;",
      () => {
        expect(() => db.acceptInvite(invite.token, invited.id)).toThrow(/boom/);
      },
    );

    const inviteRow = rawDb();
    const pendingId = (
      inviteRow.prepare("SELECT id FROM bot_invites WHERE token = ?").get(invite.token) as {
        id: string;
      }
    ).id;
    inviteRow.close();
    withTrigger(
      "CREATE TRIGGER fail_invite_delete BEFORE DELETE ON bot_invites BEGIN SELECT RAISE(ABORT, 'boom'); END;",
      "DROP TRIGGER fail_invite_delete;",
      () => {
        expect(() => db.cancelInvite(bot.id, pendingId)).toThrow(/boom/);
      },
    );

    withTrigger(
      "CREATE TRIGGER fail_log_insert BEFORE INSERT ON bot_hosting_logs BEGIN SELECT RAISE(ABORT, 'boom'); END;",
      "DROP TRIGGER fail_log_insert;",
      () => {
        expect(() => db.appendBotHostingLogs(bot.id, "run", ["line"])).toThrow(/boom/);
      },
    );
  });

  it("re-seeds an existing administrator on import", async () => {
    vi.resetModules();
    const reimported = await import("@/lib/db.server");
    expect(reimported.findUserByEmail("root@example.test")?.id).toBeTruthy();
    expect(reimported.getUserById(db.findUserByEmail("root@example.test")!.id)?.is_admin).toBe(
      true,
    );
  });
});

describe("remaining db branches", () => {
  it("lists sessions without a token or with an unknown token and revokes a different device", () => {
    const user = makeUser();
    serverMock.cookies.clear();
    expect(db.listUserSessions(user.id)).toEqual([]);
    serverMock.cookies.set("session", "unknown-token");
    expect(db.listUserSessions(user.id)).toEqual([]);

    serverMock.cookies.clear();
    const first = db.createSession(user.id);
    const second = db.createSession(user.id);
    db.setSessionCookie(second);
    const other = db.listUserSessions(user.id).find((row) => !row.current)!;
    expect(db.revokeSession(user.id, other.id)).toBe(true);
    expect(db.listUserSessions(user.id)).toHaveLength(1);
    expect(serverMock.cookies.get("session")).toBe(second);
    expect(first).toBeTruthy();
  });

  it("saves a hosting record with omitted optional fields", () => {
    const owner = makeUser();
    const bot = makeBot(owner.id);
    db.saveBotHosting({
      bot_id: bot.id,
      user_id: owner.id,
      status: "stopped",
      pid: null,
      started_at: null,
      stopped_at: null,
      last_error: null,
      version_id: null,
      updated_at: new Date().toISOString(),
    } as never);
    const row = db.getBotHosting(bot.id);
    expect(row).toMatchObject({
      desired_running: 0,
      restart_attempts: 0,
      mode: "polling",
      webhook_secret: null,
      webhook_port: null,
      restarts: 0,
      health_ok: null,
      health_checked_at: null,
      health_error: null,
    });
  });

  it("records collaborator and secret changes without a session and covers all grants", () => {
    const owner = makeUser();
    const editor = makeUser();
    const bot = makeBot(owner.id);
    serverMock.cookies.clear();

    db.addCollaborator(bot.id, editor.id, "editor", {
      host: true,
      secrets: true,
      invite: true,
      data: true,
      publish: true,
    });
    expect(db.getCollaboratorSettings(bot.id, editor.id)?.permissions).toEqual({
      host: true,
      secrets: true,
      invite: true,
      data: true,
      publish: true,
    });
    db.updateCollaboratorSettings(bot.id, editor.id, "editor", {
      host: true,
      secrets: false,
      invite: false,
      data: false,
      publish: false,
    });
    db.updateCollaboratorSettings(bot.id, editor.id, "viewer", {
      host: false,
      secrets: true,
      invite: true,
      data: true,
      publish: true,
    });
    db.removeCollaborator(bot.id, editor.id);

    db.upsertBotSecret(bot.id, "NO_SESSION", "v");
    db.deleteBotSecret(bot.id, "NO_SESSION");
    const actions = db.listBotAudit(bot.id).map((entry) => entry.actor_id);
    expect(actions).toContain(null);
  });

  it("cancels and reads invites with malformed or missing mail metadata", () => {
    type RawDb = InstanceType<typeof DatabaseSync>;
    const raw = new DatabaseSync(process.env["ANYCONSTRUCTOR_DB_PATH"]!) as RawDb;
    const owner = makeUser();
    const invited = makeUser();
    const bot = makeBot(owner.id);
    const invite = db.createInvite(bot.id, invited.email, owner.id, {
      role: "editor",
      ttlDays: 3,
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
    });
    db.createMail(invited.id, "invite", "subject", "invite", null);
    raw
      .prepare(
        "INSERT INTO mails (id, user_id, subject, body, kind, meta, read, created_at) VALUES (?, ?, ?, ?, 'invite', ?, 0, ?)",
      )
      .run("bad-meta-mail", invited.id, "bad", "bad", "{broken", new Date().toISOString());
    db.markInviteMailsRead(invited.id, invite.token);
    serverMock.cookies.clear();
    const pending = db.listPendingInvites(bot.id)[0]!;
    expect(db.cancelInvite(bot.id, pending.id)).toBe(true);
    expect(db.findInviteByToken("missing-token")).toBeNull();
    raw.close();
  });
});

describe("account data export", () => {
  it("exports owned data without password hashes or secret values", () => {
    const user = makeUser("Exporter");
    const bot = makeBot(user.id, "Export Bot");
    db.upsertBotSecret(bot.id, "API_KEY", "super-secret-value");
    db.createUserTemplate(user.id, "Saved", "telegram", makeFlow("exp"), "public");
    db.upsertTemplateReview(user.id, "builtin:base", 4, "Nice");
    db.createMail(user.id, "Hello", "Body", "general");
    db.createSession(user.id);

    const data = db.exportUserData(user.id) as {
      exported_at: string;
      account: { id: string; email: string; is_admin: boolean };
      bots: { name: string; flow: { commands: unknown[] }; secret_names: string[] }[];
      templates: { name: string }[];
      mails: { subject: string; read: boolean }[];
      sessions: unknown[];
      reviews: { template_id: string; rating: number }[];
    };
    const raw = JSON.stringify(data);
    expect(raw).not.toContain("super-secret-value");
    expect(raw).not.toContain("password_hash");
    expect(raw).not.toContain("token_hash");
    expect(data.exported_at).toBeTruthy();
    expect(data.account).toMatchObject({ id: user.id, email: user.email, is_admin: false });
    expect(data.bots).toHaveLength(1);
    expect(data.bots[0]!.secret_names).toEqual(["API_KEY"]);
    expect(data.bots[0]!.flow.commands).toEqual([]);
    expect(data.templates).toHaveLength(1);
    expect(data.mails[0]).toMatchObject({ subject: "Hello", read: false });
    expect(data.sessions).toHaveLength(1);
    expect(data.reviews[0]).toMatchObject({ template_id: "builtin:base", rating: 4 });

    expect(() => db.exportUserData("missing-user")).toThrow("accountNotFound");
  });
});

function withRawDb<T>(fn: (raw: DatabaseSync) => T): T {
  const raw = new DatabaseSync(process.env["ANYCONSTRUCTOR_DB_PATH"]!);
  try {
    return fn(raw);
  } finally {
    raw.close();
  }
}

describe("db layer fallback branches", () => {
  it("skips audit logging for an unchanged flow and stores blank simulation subjects as null", () => {
    const owner = makeUser("Auditor");
    const bot = makeBot(owner.id);
    db.updateBotFlow(owner.id, bot.id, makeFlow("same"));
    db.updateBotFlow(owner.id, bot.id, makeFlow("same"));
    const flowEntries = db.listBotAudit(bot.id).filter((row) => row.action === "flow_updated");
    expect(flowEntries).toHaveLength(1);
    db.recordSimulationRun(owner.id, bot.id, "   ");
    const entry = db.listBotAudit(bot.id).find((row) => row.action === "simulation_run");
    expect(entry).toMatchObject({ subject: null });
  });

  it("builds an https base url from forwarded headers", () => {
    serverMock.headers.set("host", "app.example.test");
    serverMock.headers.set("x-forwarded-proto", "https, http");
    expect(db.appBaseUrl()).toBe("https://app.example.test");
  });

  it("reads templates with non-array features and odd flows", () => {
    const owner = makeUser("Odd Templates");
    const priv = db.createUserTemplate(
      owner.id,
      "Odd",
      "telegram",
      makeFlow("cmd"),
      "private",
      "desc",
      ["one"],
    );
    withRawDb((raw) => {
      raw
        .prepare("UPDATE bot_templates SET features = ?, flow = ? WHERE id = ?")
        .run("{}", JSON.stringify({ commands: {} }), priv.id);
    });
    const listed = db.listUserTemplates(owner.id).find((row) => row.id === priv.id);
    expect(listed).toMatchObject({ description: "desc", features: [], commandCount: 0 });
    expect(db.getUserTemplate(owner.id, priv.id)).toMatchObject({ description: "desc" });
  });

  it("reads reviews with a missing author name", () => {
    const author = makeUser("Author2");
    const reviewer = makeUser("Reviewer2");
    const template = db.createUserTemplate(
      author.id,
      "Rev2",
      "telegram",
      makeFlow("cmd"),
      "public",
    );
    db.setTemplateStatus(template.id, "approved");
    db.upsertTemplateReview(reviewer.id, template.id, 4, "Nice");
    withRawDb((raw) => {
      raw.prepare("UPDATE users SET display_name = NULL WHERE id = ?").run(reviewer.id);
    });
    const reviews = db.listTemplateReviews(template.id).reviews;
    expect(reviews[0]).toMatchObject({ authorName: "", comment: "Nice" });
  });

  it("falls back to the invite expiry when expires_at is null", () => {
    const owner = makeUser("Inviter2");
    const invited = makeUser("Invited2");
    const bot = makeBot(owner.id);
    const { token } = db.createInvite(bot.id, invited.email, owner.id, {
      role: "editor",
      permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
      ttlDays: 7,
    });
    withRawDb((raw) => {
      raw.prepare("UPDATE bot_invites SET expires_at = NULL WHERE token = ?").run(token);
    });
    const pending = db.listPendingInvites(bot.id).find((row) => row.email === invited.email);
    expect(pending?.expires_at).toBeTruthy();
  });
});
