/**
 * Bot versions: named snapshots of the flow, listed and restored from the
 * editor's «Версии» sidebar tab. Hosting a snapshot uses the same server-fn
 * (see hosting.ts) with its version id.
 */
import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { checkFlowSize } from "./bots";
import { parseFlow, type Flow } from "./flow";

export type BotVersionSummary = {
  id: string;
  name: string;
  created_at: string;
  /** Display name of the user who saved the snapshot, if known. */
  author: string | null;
};

export type BotVersion = BotVersionSummary & { flow: Flow };

const MAX_VERSION_NAME_LENGTH = 30;

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

function parseVersionId(input: unknown): { botId: string; versionId: string } {
  const { botId } = parseBotId(input);
  const versionId = (input as { versionId?: unknown } | null)?.versionId;
  if (typeof versionId !== "string" || !versionId) throw appError("versionNotFound");
  return { botId, versionId };
}

function parseVersionName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name) throw appError("versionNameRequired");
  if (name.length > MAX_VERSION_NAME_LENGTH) {
    throw appError("versionNameTooLong", MAX_VERSION_NAME_LENGTH);
  }
  return name;
}

export const listBotVersions = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<BotVersionSummary[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listBotVersions(data.botId);
  });

export const getBotVersion = createServerFn({ method: "POST" })
  .validator(parseVersionId)
  .handler(async ({ data }): Promise<BotVersion | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    const version = db.getBotVersion(data.botId, data.versionId);
    if (!version) return null;
    return { ...version, flow: parseFlow(version.flow) };
  });

export const createBotVersion = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; name: string; flow: unknown } => {
    const { botId } = parseBotId(input);
    const i = input as { name?: unknown; flow?: unknown } | null;
    const name = parseVersionName(i?.name);
    checkFlowSize(i?.flow);
    return { botId, name, flow: i?.flow };
  })
  .handler(async ({ data }): Promise<BotVersionSummary> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    db.requireBotCapability(user.id, data.botId, "edit");
    const flow: Flow = parseFlow(data.flow);
    return db.createBotVersion(data.botId, data.name, flow, user.id);
  });
