import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import type { RealtimeEvent } from "./realtime/protocol";

export type ChatKind = "team" | "note" | "direct";

export type ChatPartner = {
  id: string;
  email: string;
  display_name: string | null;
};

export type ChatMessage = {
  id: string;
  kind: ChatKind;
  author_id: string;
  author_name: string;
  author_email: string;
  recipient_id: string | null;
  body: string;
  created_at: string;
};

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

const MAX_BODY = 4000;

function parseList(input: unknown): {
  botId: string;
  kind: ChatKind;
  recipientId?: string | undefined;
} {
  const { botId } = parseBotId(input);
  const raw = input as { kind?: unknown; recipientId?: unknown } | null;
  const kind = raw?.kind;
  if (kind !== "team" && kind !== "note" && kind !== "direct") {
    throw appError("invalidChatType");
  }
  const recipientId =
    typeof raw?.recipientId === "string" && raw.recipientId ? raw.recipientId : undefined;
  if (kind === "direct" && !recipientId) throw appError("pickRecipient");
  return { botId, kind, recipientId };
}

function parseSend(input: unknown): {
  botId: string;
  kind: ChatKind;
  recipientId?: string | undefined;
  body: string;
} {
  const parsed = parseList(input);
  const body =
    typeof (input as { body?: unknown } | null)?.body === "string"
      ? ((input as { body: string }).body ?? "").trim()
      : "";
  if (!body) throw appError("messageEmpty");
  if (body.length > MAX_BODY) throw appError("messageTooLong");
  return { ...parsed, body };
}

export type ChatMessageView = ChatMessage & { mine: boolean };

export const listChatPartners = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<ChatPartner[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listChatPartners(data.botId, user.id);
  });

export const listChatMessages = createServerFn({ method: "POST" })
  .validator(parseList)
  .handler(async ({ data }): Promise<ChatMessageView[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    if (data.kind === "direct") {
      if (!data.recipientId || !db.hasBotAccess(data.botId, data.recipientId)) {
        throw appError("recipientNotCollaborator");
      }
    }
    return db
      .listChatMessages(data.botId, user.id, data.kind, data.recipientId)
      .map((m) => ({ ...m, mine: m.author_id === user.id }));
  });

function parseMessageId(input: unknown): { id: string } {
  const id =
    typeof (input as { id?: unknown } | null)?.id === "string"
      ? (input as { id: string }).id.trim()
      : "";
  if (!id) throw appError("messageNotFound");
  return { id };
}

/** Deletes one of the current user's chat messages and pushes the removal to the room. */
export const deleteChatMessage = createServerFn({ method: "POST" })
  .validator(parseMessageId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const row = db.deleteChatMessage(user.id, data.id);
    if (!row) throw appError("messageNotFound");
    const bus = await import("./realtime/bus.server");
    const event: RealtimeEvent = {
      type: "chat-delete",
      botId: row.bot_id,
      id: row.id,
      kind: row.kind,
      authorId: row.author_id,
      recipientId: row.recipient_id,
    };
    if (row.kind === "team") {
      bus.broadcast(row.bot_id, event);
    } else if (row.kind === "note") {
      bus.sendToUsers(row.bot_id, [user.id], event);
    } else {
      bus.sendToUsers(
        row.bot_id,
        [user.id, row.recipient_id].filter((id): id is string => typeof id === "string"),
        event,
      );
    }
    return { ok: true };
  });

export const sendChatMessage = createServerFn({ method: "POST" })
  .validator(parseSend)
  .handler(async ({ data }): Promise<ChatMessage> => {
    const db = await import("./db.server");
    const { CHAT_USER_LIMIT } = await import("./auth-rate");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    // Membership alone does not stop a participant from spamming the table.
    db.enforceRateLimit(`chat:${user.id}`, CHAT_USER_LIMIT);
    if (data.kind === "direct") {
      if (!data.recipientId || data.recipientId === user.id) {
        throw appError("pickRecipient");
      }
      if (!db.hasBotAccess(data.botId, data.recipientId)) {
        throw appError("recipientNotCollaborator");
      }
    }
    const message = db.createChatMessage(
      data.botId,
      user.id,
      data.kind,
      data.kind === "direct" ? (data.recipientId ?? null) : null,
      data.body,
    );
    // Push to open editors immediately; the client appends it (and ignores the
    // echo of its own message) instead of waiting for the next refetch. Private
    // kinds are addressed to their participants only — the room must not see
    // other people's notes or direct messages.
    const bus = await import("./realtime/bus.server");
    const event: RealtimeEvent = { type: "chat", botId: data.botId, message };
    if (data.kind === "team") {
      bus.broadcast(data.botId, event);
    } else if (data.kind === "note") {
      bus.sendToUsers(data.botId, [user.id], event);
    } else {
      bus.sendToUsers(data.botId, [user.id, data.recipientId!], event);
    }
    return message;
  });
