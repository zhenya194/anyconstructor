import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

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
    return db.createChatMessage(
      data.botId,
      user.id,
      data.kind,
      data.kind === "direct" ? (data.recipientId ?? null) : null,
      data.body,
    );
  });
