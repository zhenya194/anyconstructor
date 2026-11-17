import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

export type Mail = {
  id: string;
  subject: string;
  body: string;
  kind: string;
  meta: unknown | null;
  read: boolean;
  created_at: string;
};

function parseMeta(meta: string | null): unknown | null {
  if (!meta) return null;
  try {
    return JSON.parse(meta) as unknown;
  } catch {
    return null;
  }
}

function toMail(row: {
  id: string;
  subject: string;
  body: string;
  kind: string;
  meta: string | null;
  read: boolean;
  created_at: string;
}): Mail {
  return {
    id: row.id,
    subject: row.subject,
    body: row.body,
    kind: row.kind,
    meta: parseMeta(row.meta),
    read: row.read,
    created_at: row.created_at,
  };
}

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidMailId");
  return { id };
}

function parseMarkRead(input: unknown): { id: string; read: boolean } {
  const i = input as { id?: unknown; read?: unknown } | null;
  const { id } = parseId(input);
  return { id, read: i?.read === true };
}

export const listMails = createServerFn({ method: "POST" }).handler(async (): Promise<Mail[]> => {
  const db = await import("./db.server");
  const user = db.currentSessionUser();
  if (!user) throw appError("unauthorized");
  return db.listMails(user.id).map(toMail);
});

export const unreadMailCount = createServerFn({ method: "POST" }).handler(
  async (): Promise<number> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.countUnreadMails(user.id);
  },
);

export const markMailRead = createServerFn({ method: "POST" })
  .validator(parseMarkRead)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.markMailRead(user.id, data.id, data.read);
    return { ok: true };
  });

export const markAllMailsRead = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.markAllMailsRead(user.id);
    return { ok: true };
  },
);

export const deleteMail = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.deleteMail(user.id, data.id);
    return { ok: true };
  });

export const clearMails = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.clearMails(user.id);
    return { ok: true };
  },
);
