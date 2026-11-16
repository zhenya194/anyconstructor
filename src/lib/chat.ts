import { createServerFn } from "@tanstack/react-start";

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
  if (typeof botId !== "string" || !botId) throw new Error("Некорректный id бота");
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
    throw new Error("Некорректный тип чата");
  }
  const recipientId =
    typeof raw?.recipientId === "string" && raw.recipientId ? raw.recipientId : undefined;
  if (kind === "direct" && !recipientId) throw new Error("Выберите собеседника");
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
  if (!body) throw new Error("Введите сообщение");
  if (body.length > MAX_BODY) throw new Error("Сообщение слишком длинное");
  return { ...parsed, body };
}

export type ChatMessageView = ChatMessage & { mine: boolean };

export const listChatPartners = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<ChatPartner[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    return db.listChatPartners(data.botId, user.id);
  });

export const listChatMessages = createServerFn({ method: "POST" })
  .validator(parseList)
  .handler(async ({ data }): Promise<ChatMessageView[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    if (data.kind === "direct") {
      if (!data.recipientId || !db.hasBotAccess(data.botId, data.recipientId)) {
        throw new Error("Собеседник не найден среди соавторов");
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
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    if (data.kind === "direct") {
      if (!data.recipientId || data.recipientId === user.id) {
        throw new Error("Выберите собеседника среди соавторов");
      }
      if (!db.hasBotAccess(data.botId, data.recipientId)) {
        throw new Error("Собеседник не найден среди соавторов");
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
