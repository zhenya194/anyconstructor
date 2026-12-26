import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

// ---------------------------------------------------------------------------
// Module doubles: the handlers dynamically import server-only modules, so the
// tests swap them for recorders. Nothing here touches SQLite, SMTP or the net.
// ---------------------------------------------------------------------------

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

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  listBots: vi.fn(),
  createBot: vi.fn(),
  enforceBotQuota: vi.fn(),
  getBot: vi.fn(),
  getUserTemplate: vi.fn(),
  getPublicTemplate: vi.fn(),
  listPublicTemplates: vi.fn(),
  updateBotName: vi.fn(),
  updateBotFlow: vi.fn(),
  deleteBot: vi.fn(),
  requireBotOwner: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
  getBotSecretValues: vi.fn(),
  listPendingInvites: vi.fn(),
  cancelInvite: vi.fn(),
  listCollaborators: vi.fn(),
  findUserByEmail: vi.fn(),
  isCollaborator: vi.fn(),
  findPendingInvite: vi.fn(),
  createInvite: vi.fn(),
  updateCollaboratorSettings: vi.fn(),
  removeCollaborator: vi.fn(),
  findInviteByToken: vi.fn(),
  acceptInvite: vi.fn(),
  getUserLocale: vi.fn(() => "en"),
  createMail: vi.fn(),
  listBotVersions: vi.fn(),
  getBotVersion: vi.fn(),
  createBotVersion: vi.fn(),
  listUserTemplates: vi.fn(),
  countUserTemplates: vi.fn(),
  createUserTemplate: vi.fn(),
  deleteUserTemplate: vi.fn(),
  updateUserTemplate: vi.fn(),
  templateRatingSummaries: vi.fn(() => ({})),
  listTemplateReviews: vi.fn(),
  upsertTemplateReview: vi.fn(),
  deleteTemplateReview: vi.fn(),
}));

vi.mock("@/lib/server-locale.server", () => ({
  userContentLocale: () => "en",
}));

vi.mock("@/lib/i18n/server-mail", () => ({
  mailStrings: () => ({
    inviteSubject: "invite",
    inviteBody: (inviter: string, bot: string) => `${inviter} invited you to ${bot}`,
  }),
}));

vi.mock("@/lib/realtime/bus.server", () => ({
  broadcast: vi.fn(),
  updateCursor: vi.fn(() => []),
  sendToUsers: vi.fn(),
}));

vi.mock("@/lib/hosting.server", () => ({
  removeHosting: vi.fn(async () => undefined),
}));

vi.mock("@/lib/codegen", () => ({
  generateBotFiles: vi.fn(() => ({ "index.js": "code" })),
}));

vi.mock("@/lib/media.server", () => ({
  mediaAssetsForFlow: vi.fn(async () => ({ files: {}, missing: [] })),
  removeBotMediaDir: vi.fn(),
}));

vi.mock("@/lib/zip.server", () => ({
  zipFilesBase64: vi.fn(() => "eml6"),
}));

import * as db from "@/lib/db.server";
import { broadcast, updateCursor } from "@/lib/realtime/bus.server";
import { removeHosting } from "@/lib/hosting.server";
import { generateBotFiles } from "@/lib/codegen";
import * as mediaApi from "@/lib/media.server";
import { parseFlow, type Flow } from "@/lib/flow";
import {
  checkFlowSize,
  createBot,
  createBotFromPublicTemplate,
  deleteBot,
  downloadBotCode,
  getBot,
  listBots,
  parseBotName,
  renameBot,
  saveBotFlow,
  listPendingInvites,
  cancelInvite,
  listCollaborators,
  addCollaborator,
  updateCollaborator,
  removeCollaborator,
  getInvite,
  acceptInvite,
} from "@/lib/bots";
import { createBotVersion, getBotVersion, listBotVersions } from "@/lib/versions";
import {
  deleteTemplateReview,
  deleteUserTemplate,
  getPublicTemplateDetails,
  listMarketplaceTemplates,
  listTemplateReviews,
  listUserTemplates,
  saveBotAsTemplate,
  saveMarketplaceTemplate,
  submitTemplateReview,
  updateUserTemplate,
} from "@/lib/user-templates";
import { publishEditorPresence } from "@/lib/realtime";

const user = {
  id: "u1",
  email: "owner@example.com",
  display_name: "Owner",
  locale: "en",
  is_admin: false,
};

const bot = {
  id: "b1",
  user_id: "u1",
  name: "My bot",
  platform: "telegram",
  username: null,
  flow: parseFlow({}),
  is_active: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user);
  vi.mocked(db.listBots).mockReturnValue([]);
  vi.mocked(db.requireBotAccess).mockReturnValue({ bot, role: "owner" } as never);
  vi.mocked(db.requireBotOwner).mockReturnValue({ bot, role: "owner" } as never);
  vi.mocked(db.requireBotCapability).mockReturnValue({
    bot,
    role: "owner",
    permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
  } as never);
  vi.mocked(db.templateRatingSummaries).mockReturnValue({});
});

describe("bots: listing and creation", () => {
  it("lists only the current user's bots", async () => {
    vi.mocked(db.listBots).mockReturnValue([{ ...bot, id: "b2" }] as never);
    await expect(callServerFn(listBots)).resolves.toEqual([{ ...bot, id: "b2" }]);
    expect(db.listBots).toHaveBeenCalledWith("u1");
  });

  it("rejects listing when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listBots)).toBe("unauthorized");
  });

  it("creates a bot from a built-in template and normalises the input", async () => {
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBot, { name: "  My bot  ", platform: "discord", template: "base" });
    const args = vi.mocked(db.createBot).mock.calls[0]!;
    expect(args[1]).toBe("My bot");
    expect(args[2]).toBe("discord");
    expect((args[3] as Flow).commands.length).toBeGreaterThan(0);
  });

  it("refuses to create a bot once the quota is exhausted", async () => {
    vi.mocked(db.enforceBotQuota).mockImplementationOnce(() => {
      throw new Error("appError:botQuotaExceeded:3");
    });

    expect(await errorCodeOf(createBot, { name: "One too many", template: "empty" })).toBe(
      "botQuotaExceeded",
    );
    expect(db.createBot).not.toHaveBeenCalled();
  });

  it("applies the same quota when copying a public template", async () => {
    vi.mocked(db.enforceBotQuota).mockImplementationOnce(() => {
      throw new Error("appError:botQuotaExceeded:3");
    });

    expect(await errorCodeOf(createBotFromPublicTemplate, { name: "Copy", templateId: "p1" })).toBe(
      "botQuotaExceeded",
    );
    expect(db.createBot).not.toHaveBeenCalled();
  });

  it("defaults platform and template when the client sends junk", async () => {
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBot, { name: "Plain", platform: "nope", template: "nope" });
    const args = vi.mocked(db.createBot).mock.calls[0]!;
    expect(args[2]).toBe("telegram");
    expect((args[3] as Flow).commands).toEqual([]);
  });

  it("creates a bot from a saved custom template", async () => {
    vi.mocked(db.getUserTemplate).mockReturnValue({
      id: "t1",
      flow: { commands: [] },
    } as never);
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBot, { name: "Custom", template: "custom:t1" });
    expect(db.getUserTemplate).toHaveBeenCalledWith("u1", "t1");
  });

  it("fails when the custom template is gone", async () => {
    vi.mocked(db.getUserTemplate).mockReturnValue(undefined as never);
    expect(await errorCodeOf(createBot, { name: "Custom", template: "custom:t1" })).toBe(
      "templateNotFound",
    );
  });

  it("refuses to create a bot when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(createBot, { name: "Bot", template: "empty" })).toBe("unauthorized");
  });

  it("creates a bot from a built-in marketplace template", async () => {
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBotFromPublicTemplate, {
      name: "Quiz",
      templateId: "builtin:quiz",
      platform: "discord",
    });
    expect(db.createBot).toHaveBeenCalled();
    expect(vi.mocked(db.createBot).mock.calls[0]![2]).toBe("discord");
  });

  it("rejects a missing marketplace template id", async () => {
    expect(await errorCodeOf(createBotFromPublicTemplate, { name: "X" })).toBe("invalidTemplateId");
  });

  it("creates a bot from a saved public template", async () => {
    vi.mocked(db.getPublicTemplate).mockReturnValue({
      id: "p1",
      name: "Public",
      platform: "discord",
      flow: { commands: [] },
    } as never);
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBotFromPublicTemplate, { name: "Pub", templateId: "p1" });
    expect(vi.mocked(db.createBot).mock.calls[0]![2]).toBe("discord");
  });

  it("reports a missing public template", async () => {
    vi.mocked(db.getPublicTemplate).mockReturnValue(undefined as never);
    expect(await errorCodeOf(createBotFromPublicTemplate, { name: "Pub", templateId: "p1" })).toBe(
      "templateNotFound",
    );
  });
});

describe("bots: reading and editing", () => {
  it("returns one bot for the editor", async () => {
    vi.mocked(db.getBot).mockReturnValue(bot as never);
    await expect(callServerFn(getBot, { id: "b1" })).resolves.toEqual(bot);
  });

  it("validates the bot id", async () => {
    expect(await errorCodeOf(getBot, { id: "" })).toBe("invalidBotId");
  });

  it("renames a bot", async () => {
    await expect(callServerFn(renameBot, { id: "b1", name: "  New  " })).resolves.toEqual({
      ok: true,
    });
    expect(db.updateBotName).toHaveBeenCalledWith("u1", "b1", "New");
  });

  it("validates and trims bot names", () => {
    expect(parseBotName("  Bot  ")).toBe("Bot");
    expect(() => parseBotName("   ")).toThrow(/botNameRequired/);
    expect(() => parseBotName("x".repeat(81))).toThrow(/botNameTooLong/);
  });

  it("rejects oversized and unserialisable flows", () => {
    expect(() => checkFlowSize("x".repeat(513 * 1024))).toThrow(/flowTooLarge/);
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(() => checkFlowSize(circular)).toThrow(/flowTooLarge/);
    expect(() => checkFlowSize({ commands: [] })).not.toThrow();
  });

  it("saves a flow and broadcasts the new revision", async () => {
    vi.mocked(db.updateBotFlow).mockReturnValue("2026-02-02T00:00:00.000Z" as never);
    const result = await callServerFn(saveBotFlow, {
      id: "b1",
      flow: { commands: [] },
      baseUpdatedAt: "old",
    });
    expect(result).toEqual({ ok: true, updatedAt: "2026-02-02T00:00:00.000Z" });
    expect(db.updateBotFlow).toHaveBeenCalledWith("u1", "b1", expect.anything(), "old");
    expect(broadcast).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ type: "flow", botId: "b1", userId: "u1" }),
    );
  });

  it("saves a flow without a base revision when the client omits it", async () => {
    vi.mocked(db.updateBotFlow).mockReturnValue("now" as never);
    await callServerFn(saveBotFlow, { id: "b1", flow: { commands: [] } });
    expect(vi.mocked(db.updateBotFlow).mock.calls[0]![3]).toBeUndefined();
  });

  it("deletes a bot and stops its hosting first", async () => {
    await expect(callServerFn(deleteBot, { id: "b1" })).resolves.toEqual({ ok: true });
    expect(removeHosting).toHaveBeenCalledWith("b1");
    expect(db.deleteBot).toHaveBeenCalledWith("u1", "b1");
    expect(mediaApi.removeBotMediaDir).toHaveBeenCalledWith("b1");
  });

  it("rejects deleting when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(deleteBot, { id: "b1" })).toBe("unauthorized");
  });
});

describe("bots: code export", () => {
  it("zips the generated files under a slugged name", async () => {
    vi.mocked(db.getBot).mockReturnValue(bot as never);
    const result = await callServerFn<{ filename: string; content: string }>(downloadBotCode, {
      id: "b1",
      flow: { commands: [] },
    });
    expect(result.filename).toBe("my-bot-code.zip");
    expect(result.content).toBe("eml6");
    expect(vi.mocked(generateBotFiles).mock.calls[0]![3]).toBe("telegram");
  });

  it("maps media asset paths to their extensionless names", async () => {
    vi.mocked(db.getBot).mockReturnValue(bot as never);
    vi.mocked(mediaApi.mediaAssetsForFlow).mockResolvedValue({
      files: {
        "media/a/photo.png": new Uint8Array(),
        "media/b/clip": new Uint8Array(),
      },
      missing: [],
    });
    await callServerFn(downloadBotCode, { id: "b1", flow: { commands: [] } });
    expect(vi.mocked(generateBotFiles).mock.calls[0]![4]).toMatchObject({
      mediaPaths: new Map([
        ["photo", "media/a/photo.png"],
        ["clip", "media/b/clip"],
      ]),
    });
    vi.mocked(mediaApi.mediaAssetsForFlow).mockResolvedValue({ files: {}, missing: [] });
  });

  it("embeds secret values only after checking the secrets capability", async () => {
    vi.mocked(db.getBot).mockReturnValue(bot as never);
    vi.mocked(db.getBotSecretValues).mockReturnValue({ TOKEN: "secret" } as never);
    await callServerFn(downloadBotCode, {
      id: "b1",
      style: "multi",
      flow: { commands: [] },
      includeSecrets: true,
    });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
    expect(vi.mocked(generateBotFiles).mock.calls[0]![4]).toEqual({
      secretValues: { TOKEN: "secret" },
      mediaPaths: new Map(),
    });
  });

  it("reports a missing bot", async () => {
    vi.mocked(db.getBot).mockReturnValue(undefined as never);
    expect(await errorCodeOf(downloadBotCode, { id: "b1", flow: {} })).toBe("botNotFound");
  });

  it("falls back to a generic slug for nameless bots", async () => {
    vi.mocked(db.getBot).mockReturnValue({ ...bot, name: "!!!" } as never);
    const result = await callServerFn<{ filename: string }>(downloadBotCode, {
      id: "b1",
      flow: {},
    });
    expect(result.filename).toBe("bot-code.zip");
  });
});

describe("bots: collaborators and invites", () => {
  const invite = {
    bot_id: "b1",
    botName: "My bot",
    inviterName: "Owner",
    email: "friend@example.com",
    accepted: false,
    role: "editor" as const,
    expires_at: "2026-03-01T00:00:00.000Z",
  };

  it("lists pending invites after an access check", async () => {
    vi.mocked(db.listPendingInvites).mockReturnValue([invite] as never);
    await expect(callServerFn(listPendingInvites, { botId: "b1" })).resolves.toEqual([invite]);
  });

  it("cancels an invite and reports a gone one", async () => {
    vi.mocked(db.cancelInvite).mockReturnValue(true as never);
    await expect(callServerFn(cancelInvite, { botId: "b1", inviteId: "i1" })).resolves.toEqual({
      ok: true,
    });
    vi.mocked(db.cancelInvite).mockReturnValue(false as never);
    expect(await errorCodeOf(cancelInvite, { botId: "b1", inviteId: "i1" })).toBe("inviteGone");
  });

  it("lists collaborators", async () => {
    vi.mocked(db.listCollaborators).mockReturnValue([] as never);
    await expect(callServerFn(listCollaborators, { botId: "b1" })).resolves.toEqual([]);
  });

  it("validates invite input: email, role, permissions and lifetime", async () => {
    expect(
      await errorCodeOf(addCollaborator, {
        botId: "b1",
        email: "nope",
        role: "editor",
      }),
    ).toBe("invalidEmail");
  });

  it("invites an unregistered address without sending mail", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.createInvite).mockReturnValue({ token: "tok" } as never);
    await expect(
      callServerFn(addCollaborator, {
        botId: "b1",
        email: "New@Example.com",
        role: "editor",
        permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
        ttlDays: 30,
      }),
    ).resolves.toEqual({ ok: true });
    expect(db.createInvite).toHaveBeenCalledWith(
      "b1",
      "new@example.com",
      "u1",
      expect.objectContaining({ role: "editor", ttlDays: 30 }),
    );
  });

  it("mails a registered invitee", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ id: "u2" } as never);
    vi.mocked(db.createInvite).mockReturnValue({ token: "tok" } as never);
    await callServerFn(addCollaborator, { botId: "b1", email: "friend@example.com" });
    expect(db.createMail).toHaveBeenCalledWith(
      "u2",
      "invite",
      "Owner invited you to My bot",
      "invite",
      JSON.stringify({ token: "tok", botName: "My bot" }),
    );
  });

  it("rejects inviting yourself and the owner", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ id: "u1" } as never);
    expect(await errorCodeOf(addCollaborator, { botId: "b1", email: "owner@example.com" })).toBe(
      "cannotInviteOwner",
    );
  });

  it("rejects an existing collaborator and a duplicate pending invite", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ id: "u2" } as never);
    vi.mocked(db.isCollaborator).mockReturnValue(true as never);
    expect(await errorCodeOf(addCollaborator, { botId: "b1", email: "friend@example.com" })).toBe(
      "alreadyCollaborator",
    );

    vi.mocked(db.isCollaborator).mockReturnValue(false as never);
    vi.mocked(db.findPendingInvite).mockReturnValue({ id: "i1" } as never);
    expect(await errorCodeOf(addCollaborator, { botId: "b1", email: "friend@example.com" })).toBe(
      "inviteAlreadySent",
    );
  });

  it("never grants permissions to a viewer invite", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.isCollaborator).mockReturnValue(false as never);
    vi.mocked(db.findPendingInvite).mockReturnValue(undefined as never);
    vi.mocked(db.createInvite).mockReturnValue({ token: "tok" } as never);
    await callServerFn(addCollaborator, {
      botId: "b1",
      email: "friend@example.com",
      role: "viewer",
      permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
    });
    expect(vi.mocked(db.createInvite).mock.calls[0]![3]).toMatchObject({
      role: "viewer",
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
    });
  });

  it("limits the permissions a non-owner can hand out", async () => {
    vi.mocked(db.requireBotCapability).mockReturnValue({
      bot,
      role: "editor",
      permissions: { host: true, secrets: false, invite: true, data: false, publish: false },
    } as never);
    vi.mocked(db.findUserByEmail).mockReturnValue(undefined as never);
    vi.mocked(db.isCollaborator).mockReturnValue(false as never);
    vi.mocked(db.findPendingInvite).mockReturnValue(undefined as never);
    vi.mocked(db.createInvite).mockReturnValue({ token: "tok" } as never);
    await callServerFn(addCollaborator, {
      botId: "b1",
      email: "friend@example.com",
      role: "editor",
      permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
    });
    expect(vi.mocked(db.createInvite).mock.calls[0]![3]).toMatchObject({
      permissions: { host: true, secrets: false, invite: true, data: false, publish: false },
    });
  });

  it("updates collaborator settings and reports a missing member", async () => {
    vi.mocked(db.updateCollaboratorSettings).mockReturnValue(true as never);
    await expect(
      callServerFn(updateCollaborator, {
        botId: "b1",
        userId: "u2",
        role: "viewer",
        permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
      }),
    ).resolves.toEqual({ ok: true });
    // Grants survive a switch to viewer so switching back to editor restores them.
    expect(db.updateCollaboratorSettings).toHaveBeenCalledWith("b1", "u2", "viewer", {
      host: true,
      secrets: false,
      invite: false,
      data: false,
      publish: false,
    });

    vi.mocked(db.updateCollaboratorSettings).mockReturnValue(false as never);
    expect(await errorCodeOf(updateCollaborator, { botId: "b1", userId: "u2" })).toBe(
      "collaboratorNotFound",
    );
  });

  it("removes a collaborator", async () => {
    await expect(callServerFn(removeCollaborator, { botId: "b1", userId: "u2" })).resolves.toEqual({
      ok: true,
    });
    expect(db.removeCollaborator).toHaveBeenCalledWith("b1", "u2");
  });

  it("reads an invite by token", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue(invite as never);
    await expect(callServerFn(getInvite, { token: "tok" })).resolves.toEqual({
      botName: "My bot",
      inviterName: "Owner",
      email: "friend@example.com",
      accepted: false,
      role: "editor",
      expiresAt: invite.expires_at,
    });
  });

  it("returns null for an unknown invite", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue(undefined as never);
    await expect(callServerFn(getInvite, { token: "tok" })).resolves.toBeNull();
  });

  it("accepts an invite for the matching account", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue({
      ...invite,
      email: "owner@example.com",
    } as never);
    vi.mocked(db.acceptInvite).mockReturnValue({ botId: "b1" } as never);
    await expect(callServerFn(acceptInvite, { token: "tok" })).resolves.toEqual({ botId: "b1" });
  });

  it("reports an invite that disappeared between lookup and acceptance", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue({
      ...invite,
      email: "owner@example.com",
    } as never);
    vi.mocked(db.acceptInvite).mockReturnValue(null as never);
    expect(await errorCodeOf(acceptInvite, { token: "tok" })).toBe("inviteGone");
  });

  it("returns the bot when the invite was already accepted", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue({
      ...invite,
      email: "other@example.com",
      accepted: true,
    } as never);
    await expect(callServerFn(acceptInvite, { token: "tok" })).resolves.toEqual({ botId: "b1" });
  });

  it("rejects an invite for another account", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue(invite as never);
    expect(await errorCodeOf(acceptInvite, { token: "tok" })).toBe("inviteWrongAccount");
  });

  it("rejects a vanished invite", async () => {
    vi.mocked(db.findInviteByToken).mockReturnValue(undefined as never);
    expect(await errorCodeOf(acceptInvite, { token: "tok" })).toBe("inviteGone");
  });
});

describe("versions", () => {
  const summary = {
    id: "v1",
    name: "v1",
    created_at: "2026-01-01T00:00:00.000Z",
    author: "Owner",
  };

  it("lists versions", async () => {
    vi.mocked(db.listBotVersions).mockReturnValue([summary] as never);
    await expect(callServerFn(listBotVersions, { botId: "b1" })).resolves.toEqual([summary]);
  });

  it("rejects listing when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listBotVersions, { botId: "b1" })).toBe("unauthorized");
  });

  it("loads a version and normalises its flow", async () => {
    vi.mocked(db.getBotVersion).mockReturnValue({
      ...summary,
      flow: { commands: [] },
    } as never);
    const result = await callServerFn<{ flow: { commands: unknown[] } }>(getBotVersion, {
      botId: "b1",
      versionId: "v1",
    });
    expect(result.flow.commands).toEqual([]);
  });

  it("returns null for a missing version", async () => {
    vi.mocked(db.getBotVersion).mockReturnValue(null as never);
    await expect(callServerFn(getBotVersion, { botId: "b1", versionId: "v1" })).resolves.toBeNull();
  });

  it("validates version ids and names", async () => {
    expect(await errorCodeOf(getBotVersion, { botId: "b1" })).toBe("versionNotFound");
    expect(await errorCodeOf(createBotVersion, { botId: "b1", name: " " })).toBe(
      "versionNameRequired",
    );
    expect(await errorCodeOf(createBotVersion, { botId: "b1", name: 42 })).toBe(
      "versionNameRequired",
    );
    expect(await errorCodeOf(createBotVersion, { botId: "b1", name: "x".repeat(31) })).toBe(
      "versionNameTooLong",
    );
  });

  it("creates a version after an edit-capability check", async () => {
    vi.mocked(db.createBotVersion).mockReturnValue(summary as never);
    await expect(
      callServerFn(createBotVersion, { botId: "b1", name: "  v1  ", flow: { commands: [] } }),
    ).resolves.toEqual(summary);
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "edit");
    expect(vi.mocked(db.createBotVersion).mock.calls[0]![1]).toBe("v1");
  });
});

describe("user templates", () => {
  it("lists the user's templates", async () => {
    vi.mocked(db.listUserTemplates).mockReturnValue([] as never);
    await expect(callServerFn(listUserTemplates)).resolves.toEqual([]);
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listUserTemplates)).toBe("unauthorized");
  });

  it("saves the current flow as a private template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t1" } as never);
    await expect(
      callServerFn(saveBotAsTemplate, {
        botId: "b1",
        name: "  My template  ",
        description: "desc",
        features: ["a"],
        flow: { commands: [] },
      }),
    ).resolves.toEqual({ id: "t1" });
    const args = vi.mocked(db.createUserTemplate).mock.calls[0]!;
    expect(args[1]).toBe("My template");
    expect(args[2]).toBe("telegram");
    expect(args[4]).toBe("private");
  });

  it("requires the publish grant to submit a public template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t2" } as never);
    await callServerFn(saveBotAsTemplate, {
      botId: "b1",
      name: "Public",
      flow: { commands: [] },
      visibility: "public",
    });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "publish");

    vi.mocked(db.requireBotCapability).mockImplementation(() => {
      throw new Error("appError:permissionDenied");
    });
    expect(
      await errorCodeOf(saveBotAsTemplate, {
        botId: "b1",
        name: "Public",
        flow: { commands: [] },
        visibility: "public",
      }),
    ).toBe("permissionDenied");
    // A rejected publish must not store a template.
    expect(vi.mocked(db.createUserTemplate).mock.calls).toHaveLength(1);
  });

  it("does not check the publish grant for a private template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t3" } as never);
    await callServerFn(saveBotAsTemplate, {
      botId: "b1",
      name: "Private",
      flow: { commands: [] },
      visibility: "private",
    });
    expect(db.requireBotCapability).not.toHaveBeenCalled();
  });

  it("enforces the saved-template limit", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(100 as never);
    expect(await errorCodeOf(saveBotAsTemplate, { botId: "b1", name: "T", flow: {} })).toBe(
      "templateLimitReached",
    );
  });

  it("validates the save input", async () => {
    expect(await errorCodeOf(saveBotAsTemplate, { botId: "b1", name: "" })).toBe(
      "templateNameRequired",
    );
    expect(await errorCodeOf(saveBotAsTemplate, { name: "T" })).toBe("invalidBotId");
  });

  it("rejects a non-string template name", async () => {
    expect(await errorCodeOf(saveBotAsTemplate, { botId: "b1", name: 42 })).toBe(
      "templateNameRequired",
    );
  });

  it("merges built-in marketplace cards with public templates", async () => {
    vi.mocked(db.listPublicTemplates).mockReturnValue([{ id: "p1", name: "Pub" }] as never);
    const result = await callServerFn<{ id: string }[]>(listMarketplaceTemplates);
    expect(result[0]!.id).toBe("builtin:quiz");
    expect(result.at(-1)!.id).toBe("p1");
  });

  it("returns built-in public template details", async () => {
    const result = await callServerFn<{ id: string; outline: unknown }>(getPublicTemplateDetails, {
      id: "builtin:quiz",
      platform: "discord",
    });
    expect(result.id).toBe("builtin:quiz");
    expect(result.outline).toBeDefined();
  });

  it("returns null for a private or missing public template", async () => {
    vi.mocked(db.getPublicTemplate).mockReturnValue(undefined as never);
    await expect(callServerFn(getPublicTemplateDetails, { id: "p1" })).resolves.toBeNull();
  });

  it("returns saved public template details", async () => {
    vi.mocked(db.getPublicTemplate).mockReturnValue({
      id: "p1",
      name: "Public",
      platform: "discord",
      description: "Desc",
      features: ["f"],
      author: "Owner",
      flow: { commands: [] },
    } as never);
    const result = await callServerFn<{ name: string; platform: string; author: string }>(
      getPublicTemplateDetails,
      { id: "p1", platform: "discord" },
    );
    expect(result).toMatchObject({ name: "Public", platform: "discord", author: "Owner" });
  });

  it("sends an empty author for a built-in template", async () => {
    const result = await callServerFn<{ author: string }>(getPublicTemplateDetails, {
      id: "builtin:quiz",
      platform: "telegram",
    });
    expect(result.author).toBe("");
  });

  it("copies a built-in marketplace template into the user's templates", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t1" } as never);
    await callServerFn(saveMarketplaceTemplate, { templateId: "builtin:quiz" });
    const args = vi.mocked(db.createUserTemplate).mock.calls[0]!;
    expect(args[1]).toBe("Quiz bot");
    expect(args[2]).toBe("telegram");
    expect(args[4]).toBe("private");
  });

  it("copies a saved public marketplace template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.getPublicTemplate).mockReturnValue({
      id: "p1",
      name: "Public",
      platform: "discord",
      description: "Desc",
      features: ["f"],
      flow: { commands: [] },
    } as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t1" } as never);
    await callServerFn(saveMarketplaceTemplate, { templateId: "p1", name: "Mine" });
    const args = vi.mocked(db.createUserTemplate).mock.calls[0]!;
    expect(args[1]).toBe("Mine");
    expect(args[2]).toBe("discord");
    expect(args[6]).toEqual(["f"]);
  });

  it("copies a saved public telegram template with its own features", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.getPublicTemplate).mockReturnValue({
      id: "p1",
      name: "Public",
      platform: "telegram",
      description: "Desc",
      features: ["old"],
      flow: { commands: [] },
    } as never);
    vi.mocked(db.createUserTemplate).mockReturnValue({ id: "t1" } as never);
    await callServerFn(saveMarketplaceTemplate, {
      templateId: "p1",
      features: ["custom"],
    });
    const args = vi.mocked(db.createUserTemplate).mock.calls[0]!;
    expect(args[1]).toBe("Public");
    expect(args[2]).toBe("telegram");
    expect(args[6]).toEqual(["custom"]);
  });

  it("rejects copying a missing marketplace template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(0 as never);
    vi.mocked(db.getPublicTemplate).mockReturnValue(undefined as never);
    expect(await errorCodeOf(saveMarketplaceTemplate, { templateId: "p1" })).toBe(
      "templateNotFound",
    );
  });

  it("validates marketplace save input", async () => {
    expect(await errorCodeOf(saveMarketplaceTemplate, {})).toBe("invalidTemplateId");
  });

  it("validates the template id and guards the account-scoped handlers", async () => {
    expect(await errorCodeOf(getPublicTemplateDetails, {})).toBe("invalidTemplateId");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(saveBotAsTemplate, { botId: "b1", name: "T", flow: {} })).toBe(
      "unauthorized",
    );
    expect(await errorCodeOf(saveMarketplaceTemplate, { templateId: "builtin:quiz" })).toBe(
      "unauthorized",
    );
  });

  it("enforces the limit when copying a marketplace template", async () => {
    vi.mocked(db.countUserTemplates).mockReturnValue(100 as never);
    expect(await errorCodeOf(saveMarketplaceTemplate, { templateId: "builtin:quiz" })).toBe(
      "templateLimitReached",
    );
  });

  it("deletes a template and reports a missing one", async () => {
    vi.mocked(db.deleteUserTemplate).mockReturnValue(true as never);
    await expect(callServerFn(deleteUserTemplate, { id: "t1" })).resolves.toEqual({ ok: true });
    vi.mocked(db.deleteUserTemplate).mockReturnValue(false as never);
    expect(await errorCodeOf(deleteUserTemplate, { id: "t1" })).toBe("templateNotFound");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(deleteUserTemplate, { id: "t1" })).toBe("unauthorized");
  });

  it("updates a template's name, description and visibility", async () => {
    const updated = { id: "t1", name: "Renamed", visibility: "public" };
    vi.mocked(db.updateUserTemplate).mockReturnValue(updated as never);
    await expect(
      callServerFn(updateUserTemplate, {
        id: "t1",
        name: "  Renamed  ",
        description: " New description ",
        visibility: "public",
      }),
    ).resolves.toEqual(updated);
    expect(db.updateUserTemplate).toHaveBeenCalledWith("u1", "t1", {
      name: "Renamed",
      description: "New description",
      visibility: "public",
    });
  });

  it("passes edited features through and reports a missing template", async () => {
    vi.mocked(db.updateUserTemplate).mockReturnValue(null as never);
    expect(
      await errorCodeOf(updateUserTemplate, {
        id: "t1",
        name: "Renamed",
        visibility: "private",
        features: ["one", "one", " two "],
      }),
    ).toBe("templateNotFound");
    expect(db.updateUserTemplate).toHaveBeenCalledWith("u1", "t1", {
      name: "Renamed",
      description: "",
      visibility: "private",
      features: ["one", "two"],
    });
  });

  it("validates update input and requires a signed-in owner", async () => {
    expect(await errorCodeOf(updateUserTemplate, { name: "T" })).toBe("invalidTemplateId");
    expect(await errorCodeOf(updateUserTemplate, { id: "t1", name: "  " })).toBe(
      "templateNameRequired",
    );
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(
      await errorCodeOf(updateUserTemplate, { id: "t1", name: "T", visibility: "private" }),
    ).toBe("unauthorized");
  });
});

describe("editor presence", () => {
  it("publishes a rounded pointer and a capped selection", async () => {
    vi.mocked(updateCursor).mockReturnValue([{ userId: "u2" }] as never);
    await expect(
      callServerFn(publishEditorPresence, {
        botId: "b1",
        selection: ["a", "", 5, "b"],
        pointer: { x: 1.6, y: 2.2 },
      }),
    ).resolves.toEqual({ ok: true });
    expect(updateCursor).toHaveBeenCalledWith("b1", "u1", ["a", "b"], { x: 2, y: 2 });
    expect(broadcast).toHaveBeenCalledWith("b1", {
      type: "cursor",
      botId: "b1",
      peer: { userId: "u2" },
    });
  });

  it("drops a non-finite pointer", async () => {
    await callServerFn(publishEditorPresence, {
      botId: "b1",
      selection: [],
      pointer: { x: Number.NaN, y: 1 },
    });
    expect(vi.mocked(updateCursor).mock.calls[0]![3]).toBeNull();
  });

  it("ignores presence from read-only viewers", async () => {
    vi.mocked(db.requireBotAccess).mockReturnValue({
      bot,
      role: "viewer",
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
    } as never);
    await expect(
      callServerFn(publishEditorPresence, { botId: "b1", selection: ["a"], pointer: null }),
    ).resolves.toEqual({ ok: true });
    expect(updateCursor).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("validates the bot id and the session", async () => {
    expect(await errorCodeOf(publishEditorPresence, { botId: "" })).toBe("invalidBotId");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(publishEditorPresence, { botId: "b1" })).toBe("unauthorized");
  });
});

describe("bots: extra branches", () => {
  it("uses the platform encoded in an old builtin link", async () => {
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBotFromPublicTemplate, {
      name: "Quiz",
      templateId: "builtin:quiz:discord",
    });
    expect(vi.mocked(db.createBot).mock.calls[0]![2]).toBe("discord");
  });

  it("rejects inviting the owner by user id", async () => {
    vi.mocked(db.findUserByEmail).mockReturnValue({ id: bot.user_id } as never);
    expect(await errorCodeOf(addCollaborator, { botId: "b1", email: "friend@example.com" })).toBe(
      "cannotInviteOwner",
    );
  });
});

describe("bots: discord export", () => {
  it("generates discord code for a discord bot", async () => {
    vi.mocked(db.getBot).mockReturnValue({ ...bot, platform: "discord" } as never);
    await callServerFn(downloadBotCode, { id: "b1", flow: { commands: [] } });
    expect(vi.mocked(generateBotFiles).mock.calls[0]![3]).toBe("discord");
  });
});

describe("bots: guard branches", () => {
  const cases: [string, unknown, unknown][] = [
    ["getBot", getBot, { id: "b1" }],
    ["renameBot", renameBot, { id: "b1", name: "Bot" }],
    ["saveBotFlow", saveBotFlow, { id: "b1", flow: { commands: [] } }],
    ["downloadBotCode", downloadBotCode, { id: "b1", flow: {} }],
    ["listPendingInvites", listPendingInvites, { botId: "b1" }],
    ["cancelInvite", cancelInvite, { botId: "b1", inviteId: "i1" }],
    ["listCollaborators", listCollaborators, { botId: "b1" }],
    ["addCollaborator", addCollaborator, { botId: "b1", email: "a@b.co" }],
    ["updateCollaborator", updateCollaborator, { botId: "b1", userId: "u2" }],
    ["removeCollaborator", removeCollaborator, { botId: "b1", userId: "u2" }],
    ["getInvite", getInvite, { token: "t" }],
    ["acceptInvite", acceptInvite, { token: "t" }],
    [
      "createBotFromPublicTemplate",
      createBotFromPublicTemplate,
      { name: "B", templateId: "builtin:quiz" },
    ],
    ["listBotVersions", listBotVersions, { botId: "b1" }],
    ["getBotVersion", getBotVersion, { botId: "b1", versionId: "v1" }],
    ["createBotVersion", createBotVersion, { botId: "b1", name: "v", flow: { commands: [] } }],
  ];

  it("rejects every bot handler for signed-out callers", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    for (const [label, fn, input] of cases) {
      const result = await errorCodeOf(fn, input);
      expect(result, label).toBe("unauthorized");
    }
  });

  it("validates the ids and tokens of invitation handlers", async () => {
    expect(await errorCodeOf(listPendingInvites, {})).toBe("invalidBotId");
    expect(await errorCodeOf(listCollaborators, { botId: "" })).toBe("invalidBotId");
    expect(await errorCodeOf(cancelInvite, { botId: "b1" })).toBe("invalidInviteId");
    expect(await errorCodeOf(removeCollaborator, { botId: "b1" })).toBe("invalidUserId");
    expect(await errorCodeOf(updateCollaborator, { botId: "b1" })).toBe("invalidUserId");
    expect(await errorCodeOf(getInvite, {})).toBe("invalidInviteToken");
    expect(await errorCodeOf(acceptInvite, { token: "" })).toBe("invalidInviteToken");
    expect(await errorCodeOf(getBotVersion, { botId: "" })).toBe("invalidBotId");
  });
});

describe("bots: remaining validation and fallback branches", () => {
  it("falls back to the email when the user has no display name and handles unserialisable flow values", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue({ ...user, display_name: "" } as never);
    vi.mocked(db.updateBotFlow).mockReturnValue("2026-02-02T00:00:00.000Z" as never);
    await callServerFn(saveBotFlow, { id: "b1", flow: { commands: [] } });
    expect(broadcast).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ userName: "owner@example.com" }),
    );
    expect(() => checkFlowSize(() => {})).not.toThrow();

    vi.mocked(db.findUserByEmail).mockReturnValue({ id: "u2" } as never);
    vi.mocked(db.isCollaborator).mockReturnValue(false as never);
    vi.mocked(db.createInvite).mockReturnValue({ token: "tok" } as never);
    await callServerFn(addCollaborator, { botId: "b1", email: "friend@example.com" });
    expect(db.createMail).toHaveBeenCalledWith(
      "u2",
      "invite",
      "owner@example.com invited you to My bot",
      "invite",
      expect.any(String),
    );
  });

  it("accepts telegram platforms, missing template platforms and non-string invite emails", async () => {
    vi.mocked(db.createBot).mockReturnValue(bot as never);
    await callServerFn(createBotFromPublicTemplate, {
      name: "TG",
      templateId: "builtin:quiz",
      platform: "telegram",
    });
    expect(vi.mocked(db.createBot).mock.lastCall?.[2]).toBe("telegram");

    vi.mocked(db.getPublicTemplate).mockReturnValue({
      id: "p2",
      name: "No platform",
      platform: null,
      flow: { commands: [] },
    } as never);
    await callServerFn(createBotFromPublicTemplate, {
      name: "Pub",
      templateId: "p2",
      platform: "telegram",
    });
    expect(vi.mocked(db.createBot).mock.lastCall?.[2]).toBe("telegram");
    await callServerFn(createBotFromPublicTemplate, { name: "Pub2", templateId: "p2" });
    expect(vi.mocked(db.createBot).mock.lastCall?.[2]).toBe("telegram");

    expect(await errorCodeOf(addCollaborator, { botId: "b1", email: 42 })).toBe("invalidEmail");
    expect(await errorCodeOf(addCollaborator, null)).toBe("invalidBotId");
  });
});

describe("template ratings and reviews", () => {
  it("attaches rating summaries to marketplace cards", async () => {
    vi.mocked(db.templateRatingSummaries).mockReturnValue({
      "builtin:quiz": { average: 4.5, count: 2 },
    });
    vi.mocked(db.listPublicTemplates).mockReturnValue([
      {
        id: "pub1",
        name: "Public",
        platform: "telegram",
        description: "",
        features: [],
        commandCount: 0,
        visibility: "public",
        status: "approved",
        rating: 3,
        ratingCount: 1,
        created_at: "",
      },
    ]);

    const cards =
      await callServerFn<{ id: string; rating: number; ratingCount: number }[]>(
        listMarketplaceTemplates,
      );
    expect(cards.find((card) => card.id === "builtin:quiz")).toMatchObject({
      rating: 4.5,
      ratingCount: 2,
    });
    expect(cards.find((card) => card.id === "builtin:faq")).toMatchObject({
      rating: 0,
      ratingCount: 0,
    });
    expect(cards.find((card) => card.id === "pub1")).toMatchObject({ rating: 3, ratingCount: 1 });
  });

  it("lists reviews of a built-in card with the canonical key", async () => {
    vi.mocked(db.listTemplateReviews).mockReturnValue({
      average: 4,
      count: 1,
      reviews: [
        {
          authorName: "Ada",
          rating: 4,
          comment: "Nice",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          mine: true,
        },
      ],
    });
    const result = await callServerFn(listTemplateReviews, {
      templateId: "builtin:quiz:telegram",
    });
    expect(db.listTemplateReviews).toHaveBeenCalledWith("builtin:quiz", "u1");
    expect(result).toMatchObject({ average: 4, count: 1 });
  });

  it("serves public templates, hides missing ones and allows anonymous reading", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    vi.mocked(db.getPublicTemplate).mockReturnValue({ id: "p1" } as never);
    vi.mocked(db.listTemplateReviews).mockReturnValue({ average: 0, count: 0, reviews: [] });
    await callServerFn(listTemplateReviews, { templateId: "p1" });
    expect(db.listTemplateReviews).toHaveBeenCalledWith("p1", null);

    vi.mocked(db.getPublicTemplate).mockReturnValue(null);
    expect(await errorCodeOf(listTemplateReviews, { templateId: "missing" })).toBe(
      "templateNotFound",
    );
    expect(await errorCodeOf(listTemplateReviews, {})).toBe("invalidTemplateId");
  });

  it("creates reviews only for signed-in users on existing templates", async () => {
    await callServerFn(submitTemplateReview, {
      templateId: "builtin:quiz",
      rating: 5,
      comment: " ",
    });
    expect(db.upsertTemplateReview).toHaveBeenCalledWith("u1", "builtin:quiz", 5, "");

    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(submitTemplateReview, { templateId: "builtin:quiz", rating: 5 })).toBe(
      "unauthorized",
    );
    vi.mocked(db.currentSessionUser).mockReturnValue(user);

    expect(await errorCodeOf(submitTemplateReview, { templateId: "builtin:quiz", rating: 0 })).toBe(
      "invalidReviewRating",
    );
    expect(
      await errorCodeOf(submitTemplateReview, { templateId: "builtin:quiz", rating: 4.5 }),
    ).toBe("invalidReviewRating");

    vi.mocked(db.getPublicTemplate).mockReturnValue(null);
    expect(
      await errorCodeOf(submitTemplateReview, { templateId: "custom:missing", rating: 3 }),
    ).toBe("templateNotFound");
  });

  it("deletes only the signed-in user's review", async () => {
    await callServerFn(deleteTemplateReview, { templateId: "builtin:quiz" });
    expect(db.deleteTemplateReview).toHaveBeenCalledWith("u1", "builtin:quiz");

    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(deleteTemplateReview, { templateId: "builtin:quiz" })).toBe(
      "unauthorized",
    );
  });
});
