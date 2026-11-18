import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import {
  emptyScoreDocument,
  isInstrument,
  MAX_SCORE_NAME_LENGTH,
  normalizeScoreDocument,
} from "./music/score";
import type { Instrument, Score, ScoreSummary } from "./music/types";

export type { Instrument, Score, ScoreSummary };

/** Serialized-document cap: keeps rows and autosaves bounded. */
export const MAX_SCORE_BYTES = 256 * 1024;

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidScoreId");
  return { id };
}

/** Trims and validates a score name shared by create/rename. */
export function parseScoreName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name) throw appError("scoreNameRequired");
  if (name.length > MAX_SCORE_NAME_LENGTH) {
    throw appError("scoreNameTooLong", MAX_SCORE_NAME_LENGTH);
  }
  return name;
}

function checkScoreSize(document: unknown): void {
  let size = 0;
  try {
    size = JSON.stringify(document ?? null)?.length ?? 0;
  } catch {
    size = MAX_SCORE_BYTES + 1; // unserializable input: fail closed
  }
  if (size > MAX_SCORE_BYTES) throw appError("scoreTooLarge");
}

export const listScores = createServerFn({ method: "POST" }).handler(
  async (): Promise<ScoreSummary[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.listScores(user.id);
  },
);

export const createScore = createServerFn({ method: "POST" })
  .validator((input: unknown): { name: string; instrument: Instrument } => {
    const i = input as { name?: unknown; instrument?: unknown } | null;
    if (!isInstrument(i?.instrument)) throw appError("invalidInstrument");
    return { name: parseScoreName(i?.name), instrument: i.instrument };
  })
  .handler(async ({ data }): Promise<Score> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.createScore(user.id, data.name, data.instrument, emptyScoreDocument());
  });

export const getScore = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<Score | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.getScore(user.id, data.id);
  });

export const saveScoreDocument = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; document: unknown } => {
    const { id } = parseId(input);
    const document = (input as { document?: unknown } | null)?.document;
    checkScoreSize(document);
    return { id, document };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.updateScoreDocument(user.id, data.id, normalizeScoreDocument(data.document));
    return { ok: true };
  });

export const renameScore = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; name: string } => {
    const { id } = parseId(input);
    return { id, name: parseScoreName((input as { name?: unknown } | null)?.name) };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.updateScoreName(user.id, data.id, data.name);
    return { ok: true };
  });

export const deleteScore = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.deleteScore(user.id, data.id);
    return { ok: true };
  });
