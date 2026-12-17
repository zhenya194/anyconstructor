import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  listMails: vi.fn(),
  countUnreadMails: vi.fn(),
  markMailRead: vi.fn(),
  markAllMailsRead: vi.fn(),
  deleteMail: vi.fn(),
  clearMails: vi.fn(),
  requireBotAccess: vi.fn(),
  listChatPartners: vi.fn(),
  listChatMessages: vi.fn(),
  hasBotAccess: vi.fn(),
  createChatMessage: vi.fn(),
  deleteChatMessage: vi.fn(),
  enforceRateLimit: vi.fn(),
}));

vi.mock("@/lib/realtime/bus.server", () => ({
  broadcast: vi.fn(),
  sendToUsers: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { broadcast, sendToUsers } from "@/lib/realtime/bus.server";
import {
  clearMails,
  deleteMail,
  listMails,
  markAllMailsRead,
  markMailRead,
  unreadMailCount,
} from "@/lib/mail";
import { deleteChatMessage, listChatMessages, listChatPartners, sendChatMessage } from "@/lib/chat";
import { countProjects, filterProjects } from "@/lib/projects";
import {
  DEFAULT_INVITE_TTL_DAYS,
  NO_PERMISSIONS,
  OWNER_PERMISSIONS,
  effectivePermissions,
  hasAnyPermission,
  invitePermissions,
  limitPermissions,
  parseCollaboratorRole,
  parseInviteTtlDays,
  parsePermissions,
} from "@/lib/roles";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  is_admin: false,
};

const row = {
  id: "m1",
  subject: "Subject",
  body: "Body",
  kind: "invite",
  meta: JSON.stringify({ token: "tok", botName: "Bot" }),
  read: false,
  created_at: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.requireBotAccess).mockReturnValue({ bot: {}, role: "owner" } as never);
});

describe("mail", () => {
  it("maps stored mail, parsing valid metadata", async () => {
    vi.mocked(db.listMails).mockReturnValue([row] as never);
    await expect(callServerFn(listMails)).resolves.toEqual([
      { ...row, meta: { token: "tok", botName: "Bot" } },
    ]);
  });

  it("returns null metadata for empty, malformed or incomplete JSON", async () => {
    vi.mocked(db.listMails).mockReturnValue([
      { ...row, id: "m1", meta: null },
      { ...row, id: "m2", meta: "{bad" },
      { ...row, id: "m3", meta: JSON.stringify({ token: "tok" }) },
      { ...row, id: "m4", meta: JSON.stringify({ token: 1, botName: "Bot" }) },
    ] as never);
    const result = await callServerFn<{ meta: unknown }[]>(listMails);
    expect(result.map((m) => m.meta)).toEqual([null, null, null, null]);
  });

  it("rejects listing when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listMails)).toBe("unauthorized");
  });

  it("counts unread mail", async () => {
    vi.mocked(db.countUnreadMails).mockReturnValue(4 as never);
    await expect(callServerFn(unreadMailCount)).resolves.toBe(4);
  });

  it("marks one mail read or unread", async () => {
    await expect(callServerFn(markMailRead, { id: "m1", read: true })).resolves.toEqual({
      ok: true,
    });
    expect(db.markMailRead).toHaveBeenCalledWith("u1", "m1", true);
    await callServerFn(markMailRead, { id: "m1" });
    expect(db.markMailRead).toHaveBeenLastCalledWith("u1", "m1", false);
    expect(await errorCodeOf(markMailRead, { id: "" })).toBe("invalidMailId");
  });

  it("marks everything read, deletes one mail and clears the mailbox", async () => {
    await expect(callServerFn(markAllMailsRead)).resolves.toEqual({ ok: true });
    expect(db.markAllMailsRead).toHaveBeenCalledWith("u1");

    await expect(callServerFn(deleteMail, { id: "m1" })).resolves.toEqual({ ok: true });
    expect(db.deleteMail).toHaveBeenCalledWith("u1", "m1");

    await expect(callServerFn(clearMails)).resolves.toEqual({ ok: true });
    expect(db.clearMails).toHaveBeenCalledWith("u1");
  });
});

describe("chat", () => {
  const message = {
    id: "c1",
    kind: "team" as const,
    author_id: "u1",
    author_name: "User",
    author_email: "user@example.com",
    recipient_id: null,
    body: "Hi",
    created_at: "2026-01-01T00:00:00.000Z",
  };

  it("lists chat partners", async () => {
    vi.mocked(db.listChatPartners).mockReturnValue([{ id: "u2" }] as never);
    await expect(callServerFn(listChatPartners, { botId: "b1" })).resolves.toEqual([{ id: "u2" }]);
  });

  it("lists messages and marks the current user's own", async () => {
    vi.mocked(db.listChatMessages).mockReturnValue([
      message,
      { ...message, id: "c2", author_id: "u2" },
    ] as never);
    const result = await callServerFn<{ mine: boolean }[]>(listChatMessages, {
      botId: "b1",
      kind: "team",
    });
    expect(result.map((m) => m.mine)).toEqual([true, false]);
  });

  it("validates chat kind and direct recipient", async () => {
    expect(await errorCodeOf(listChatMessages, { botId: "b1" })).toBe("invalidChatType");
    expect(await errorCodeOf(listChatMessages, { botId: "b1", kind: "direct" })).toBe(
      "pickRecipient",
    );
    expect(await errorCodeOf(listChatMessages, { botId: "", kind: "team" })).toBe("invalidBotId");
  });

  it("requires the direct recipient to be a collaborator", async () => {
    vi.mocked(db.hasBotAccess).mockReturnValue(false as never);
    expect(
      await errorCodeOf(listChatMessages, { botId: "b1", kind: "direct", recipientId: "u2" }),
    ).toBe("recipientNotCollaborator");
  });

  it("validates the message body", async () => {
    expect(await errorCodeOf(sendChatMessage, { botId: "b1", kind: "team" })).toBe("messageEmpty");
    expect(
      await errorCodeOf(sendChatMessage, {
        botId: "b1",
        kind: "team",
        body: "x".repeat(4001),
      }),
    ).toBe("messageTooLong");
  });

  it("broadcasts team messages to the whole room", async () => {
    vi.mocked(db.createChatMessage).mockReturnValue(message as never);
    await expect(
      callServerFn(sendChatMessage, { botId: "b1", kind: "team", body: "  Hi  " }),
    ).resolves.toEqual(message);
    expect(db.createChatMessage).toHaveBeenCalledWith("b1", "u1", "team", null, "Hi");
    expect(broadcast).toHaveBeenCalledWith("b1", { type: "chat", botId: "b1", message });
    expect(sendToUsers).not.toHaveBeenCalled();
  });

  it("sends notes only to their author", async () => {
    vi.mocked(db.createChatMessage).mockReturnValue({ ...message, kind: "note" } as never);
    await callServerFn(sendChatMessage, { botId: "b1", kind: "note", body: "idea" });
    expect(sendToUsers).toHaveBeenCalledWith(
      "b1",
      ["u1"],
      expect.objectContaining({ type: "chat" }),
    );
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("sends direct messages to both participants", async () => {
    vi.mocked(db.hasBotAccess).mockReturnValue(true as never);
    const direct = { ...message, kind: "direct" as const, recipient_id: "u2" };
    vi.mocked(db.createChatMessage).mockReturnValue(direct as never);
    await callServerFn(sendChatMessage, {
      botId: "b1",
      kind: "direct",
      recipientId: "u2",
      body: "hey",
    });
    expect(db.createChatMessage).toHaveBeenCalledWith("b1", "u1", "direct", "u2", "hey");
    expect(sendToUsers).toHaveBeenCalledWith("b1", ["u1", "u2"], {
      type: "chat",
      botId: "b1",
      message: direct,
    });
  });

  it("rejects a direct message to yourself or to a non-collaborator", async () => {
    expect(
      await errorCodeOf(sendChatMessage, {
        botId: "b1",
        kind: "direct",
        recipientId: "u1",
        body: "hey",
      }),
    ).toBe("pickRecipient");

    vi.mocked(db.hasBotAccess).mockReturnValue(false as never);
    expect(
      await errorCodeOf(sendChatMessage, {
        botId: "b1",
        kind: "direct",
        recipientId: "u2",
        body: "hey",
      }),
    ).toBe("recipientNotCollaborator");
  });

  it("deletes the user's own message and pushes the removal", async () => {
    vi.mocked(db.deleteChatMessage).mockReturnValue({
      id: "c1",
      bot_id: "b1",
      kind: "team",
      author_id: "u1",
      recipient_id: null,
    } as never);
    await expect(callServerFn(deleteChatMessage, { id: "c1" })).resolves.toEqual({ ok: true });
    expect(db.deleteChatMessage).toHaveBeenCalledWith("u1", "c1");
    expect(broadcast).toHaveBeenCalledWith("b1", {
      type: "chat-delete",
      botId: "b1",
      id: "c1",
      kind: "team",
      authorId: "u1",
      recipientId: null,
    });
  });

  it("sends direct chat deletions to both participants only", async () => {
    vi.mocked(db.deleteChatMessage).mockReturnValue({
      id: "c2",
      bot_id: "b1",
      kind: "direct",
      author_id: "u1",
      recipient_id: "u2",
    } as never);
    await callServerFn(deleteChatMessage, { id: "c2" });
    expect(sendToUsers).toHaveBeenCalledWith(
      "b1",
      ["u1", "u2"],
      expect.objectContaining({ type: "chat-delete" }),
    );
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("rejects deleting a message that is missing or belongs to someone else", async () => {
    vi.mocked(db.deleteChatMessage).mockReturnValue(null as never);
    expect(await errorCodeOf(deleteChatMessage, { id: "c1" })).toBe("messageNotFound");
    expect(await errorCodeOf(deleteChatMessage, { id: "" })).toBe("messageNotFound");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(deleteChatMessage, { id: "c1" })).toBe("unauthorized");
  });

  it("rejects chat when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listChatPartners, { botId: "b1" })).toBe("unauthorized");
    expect(await errorCodeOf(sendChatMessage, { botId: "b1", kind: "team", body: "x" })).toBe(
      "unauthorized",
    );
  });
});

describe("mail and chat: auth guards", () => {
  it("rejects every mail handler for signed-out callers", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(unreadMailCount)).toBe("unauthorized");
    expect(await errorCodeOf(markAllMailsRead)).toBe("unauthorized");
    expect(await errorCodeOf(markMailRead, { id: "m1" })).toBe("unauthorized");
    expect(await errorCodeOf(deleteMail, { id: "m1" })).toBe("unauthorized");
    expect(await errorCodeOf(clearMails)).toBe("unauthorized");
  });

  it("rejects reading chat messages when signed out", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listChatMessages, { botId: "b1", kind: "team" })).toBe("unauthorized");
  });

  it("requires a recipient for direct message reads", async () => {
    expect(await errorCodeOf(listChatMessages, { botId: "b1", kind: "direct" })).toBe(
      "pickRecipient",
    );
  });
});

describe("project filtering", () => {
  const projects = [
    { name: "Shop Bot", kind: "telegram" as const },
    { name: "Support bot", kind: "discord" as const },
    { name: "Quiz", kind: "telegram" as const },
  ];

  it("filters by a case-insensitive name query", () => {
    expect(filterProjects(projects, { search: "  BOT " })).toHaveLength(2);
    expect(filterProjects(projects, { search: "quiz" })).toEqual([projects[2]]);
    expect(filterProjects(projects)).toHaveLength(3);
  });

  it("filters by platform", () => {
    expect(filterProjects(projects, { filter: "discord" })).toEqual([projects[1]]);
    expect(filterProjects(projects, { filter: "all" })).toHaveLength(3);
  });

  it("combines the query and the platform filter", () => {
    expect(filterProjects(projects, { search: "bot", filter: "telegram" })).toEqual([projects[0]]);
    expect(filterProjects(projects, { search: "nothing" })).toEqual([]);
  });

  it("counts projects per platform", () => {
    expect(countProjects(projects)).toEqual({ all: 3, telegram: 2, discord: 1 });
  });
});

describe("roles and permissions", () => {
  it("parses collaborator roles, defaulting to editor", () => {
    expect(parseCollaboratorRole("viewer")).toBe("viewer");
    expect(parseCollaboratorRole("editor")).toBe("editor");
    expect(parseCollaboratorRole(undefined)).toBe("editor");
  });

  it("reads permission booleans and treats anything else as false", () => {
    expect(parsePermissions({ host: true, secrets: 1, invite: "yes" })).toEqual({
      host: true,
      secrets: false,
      invite: false,
      data: false,
      publish: false,
    });
    expect(parsePermissions({ data: true, publish: true })).toEqual({
      host: false,
      secrets: false,
      invite: false,
      data: true,
      publish: true,
    });
    expect(parsePermissions(null)).toEqual(NO_PERMISSIONS);
  });

  it("grants viewers no permissions and editors their own", () => {
    expect(invitePermissions("viewer", OWNER_PERMISSIONS)).toEqual(NO_PERMISSIONS);
    expect(
      invitePermissions("editor", {
        host: true,
        secrets: false,
        invite: true,
        data: true,
        publish: false,
      }),
    ).toEqual({ host: true, secrets: false, invite: true, data: true, publish: false });
  });

  it("computes effective permissions per role", () => {
    expect(effectivePermissions("owner")).toEqual(OWNER_PERMISSIONS);
    expect(effectivePermissions("viewer", OWNER_PERMISSIONS)).toEqual(NO_PERMISSIONS);
    expect(
      effectivePermissions("editor", {
        host: true,
        secrets: false,
        invite: false,
        data: true,
        publish: false,
      }),
    ).toEqual({ host: true, secrets: false, invite: false, data: true, publish: false });
    expect(effectivePermissions("editor", null)).toEqual(NO_PERMISSIONS);
  });

  it("clamps invite lifetimes to the offered options", () => {
    expect(parseInviteTtlDays("1")).toBe(1);
    expect(parseInviteTtlDays(30)).toBe(30);
    expect(parseInviteTtlDays(999)).toBe(DEFAULT_INVITE_TTL_DAYS);
    expect(parseInviteTtlDays(undefined)).toBe(DEFAULT_INVITE_TTL_DAYS);
  });

  it("limits granted permissions to what the inviter holds", () => {
    expect(
      limitPermissions(
        { host: true, secrets: true, invite: true, data: true, publish: true },
        { host: true, secrets: false, invite: false, data: false, publish: false },
      ),
    ).toEqual({ host: true, secrets: false, invite: false, data: false, publish: false });
  });

  it("detects whether any permission is granted", () => {
    expect(hasAnyPermission(NO_PERMISSIONS)).toBe(false);
    expect(
      hasAnyPermission({ host: false, secrets: true, invite: false, data: false, publish: false }),
    ).toBe(true);
    expect(
      hasAnyPermission({ host: false, secrets: false, invite: false, data: true, publish: false }),
    ).toBe(true);
    expect(
      hasAnyPermission({ host: false, secrets: false, invite: false, data: false, publish: true }),
    ).toBe(true);
  });
});
