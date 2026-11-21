/**
 * Bot hosting: server functions that start/stop the generated Python bot on the
 * server and expose its live status. The process manager itself lives in
 * hosting.server.ts (Node-only) and is reached through dynamic imports.
 */
import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { checkFlowSize } from "./bots";
import { parseFlow, flowSecretRefs, type Flow } from "./flow";
import { HOSTING_START_LIMIT } from "./auth-rate";

export type HostingStatus = "stopped" | "starting" | "running" | "error";

/** Status fields produced by the process manager (token/log are added by the server fns). */
export type HostingRuntimeState = {
  status: HostingStatus;
  pid: number | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
};

export type HostingState = HostingRuntimeState & {
  /** Secret name the platform reads the token from (BOT_TOKEN / DISCORD_TOKEN). */
  tokenName: string;
  /** Whether the bot already has a stored token secret. */
  tokenConfigured: boolean;
  /** Last lines of the hosted process output (may be empty). */
  logTail: string;
};

/** How many bots one user may host at the same time. */
export const MAX_HOSTED_PER_USER = 5;

/** Telegram/Discord bot tokens are dot/dash/colon-safe; anything else is rejected. */
export const HOSTING_TOKEN_RE = /^[A-Za-z0-9._:-]{10,512}$/;

/** Env var the generated bot reads its token from, depending on the platform. */
export function hostingTokenName(platform: string): "BOT_TOKEN" | "DISCORD_TOKEN" {
  return platform === "discord" ? "DISCORD_TOKEN" : "BOT_TOKEN";
}

/** Candidate secret / environment variable names for the platform's bot token. */
export function hostingTokenCandidates(platform: string): string[] {
  return platform === "discord"
    ? ["DISCORD_TOKEN", "DISCORD_BOT_TOKEN", "BOT_TOKEN", "TOKEN"]
    : ["BOT_TOKEN", "TELEGRAM_BOT_TOKEN", "TELEGRAM_TOKEN", "TG_TOKEN", "TOKEN"];
}

/**
 * Trims and validates an optional token supplied by the client. Returns
 * `undefined` when the field is empty (use the stored secret instead) and
 * throws a coded error for malformed values.
 */
export function normalizeHostingToken(input: unknown): string | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "string") throw appError("invalidHostingToken");
  const token = input.trim();
  if (token.length === 0) return undefined;
  if (!HOSTING_TOKEN_RE.test(token)) throw appError("invalidHostingToken");
  return token;
}

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

function parseStart(input: unknown): { botId: string; flow: unknown; token?: string } {
  const i = input as { botId?: unknown; flow?: unknown; token?: unknown } | null;
  const { botId } = parseBotId(i);
  checkFlowSize(i?.flow);
  const token = normalizeHostingToken(i?.token);
  return token === undefined ? { botId, flow: i?.flow } : { botId, flow: i?.flow, token };
}

export const getBotHosting = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const { bot } = db.requireBotAccess(user.id, data.botId);
    const manager = await import("./hosting.server");
    const state = await manager.readHostingState(data.botId);
    const tokenName = hostingTokenName(bot.platform);
    const candidates = hostingTokenCandidates(bot.platform);
    const storedSecrets = db.listBotSecrets(data.botId);
    const hasDbToken = storedSecrets.some((s) => candidates.includes(s.name));
    const hasEnvToken = candidates.some((name) => !!process.env[name]?.trim());
    return {
      ...state,
      tokenName,
      tokenConfigured: hasDbToken || hasEnvToken,
      logTail: manager.readHostingLog(data.botId),
    };
  });

export const startBotHosting = createServerFn({ method: "POST" })
  .validator(parseStart)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const bot = db.requireBotOwner(user.id, data.botId);
    const platform = bot.platform === "discord" ? "discord" : "telegram";
    const tokenName = hostingTokenName(platform);
    const candidates = hostingTokenCandidates(platform);

    // A token entered in the dialog is stored as a regular encrypted secret, so
    // later starts reuse it and the download dialog can see it too.
    if (data.token) db.upsertBotSecret(bot.id, tokenName, data.token);

    // Resolve token: explicit param -> stored secrets -> server environment (.env)
    let token = data.token;
    if (!token) {
      const stored = db.getBotSecretValues(bot.id, candidates);
      for (const name of candidates) {
        if (stored[name]?.trim()) {
          token = stored[name]!.trim();
          break;
        }
      }
    }
    if (!token) {
      for (const name of candidates) {
        const envVal = process.env[name]?.trim();
        if (envVal) {
          token = envVal;
          break;
        }
      }
    }
    if (!token) throw appError("hostingTokenRequired", tokenName);

    const manager = await import("./hosting.server");
    if (manager.countRunningForUser(user.id) >= MAX_HOSTED_PER_USER) {
      throw appError("hostingLimit", MAX_HOSTED_PER_USER);
    }
    db.enforceRateLimit(`hosting-start:${user.id}`, HOSTING_START_LIMIT);

    const flow: Flow = parseFlow(data.flow);
    // Hosting always runs exactly what the editor shows, even if autosave lagged.
    db.updateBotFlow(user.id, bot.id, flow);

    const secretRefs = flowSecretRefs(flow);
    const secretValues = db.getBotSecretValues(bot.id, secretRefs);
    for (const ref of secretRefs) {
      if (!secretValues[ref] && process.env[ref]?.trim()) {
        secretValues[ref] = process.env[ref]!.trim();
      }
    }

    await manager.startHosting({
      botId: bot.id,
      userId: user.id,
      botName: bot.name,
      platform,
      flow,
      tokenName,
      token,
      secretValues,
    });

    const state = await manager.readHostingState(bot.id);
    return {
      ...state,
      tokenName,
      tokenConfigured: true,
      logTail: manager.readHostingLog(bot.id),
    };
  });

export const stopBotHosting = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const bot = db.requireBotOwner(user.id, data.botId);
    const manager = await import("./hosting.server");
    await manager.stopHosting(data.botId);
    const state = await manager.readHostingState(data.botId);
    const tokenName = hostingTokenName(bot.platform);
    const candidates = hostingTokenCandidates(bot.platform);
    const storedSecrets = db.listBotSecrets(data.botId);
    const hasDbToken = storedSecrets.some((s) => candidates.includes(s.name));
    const hasEnvToken = candidates.some((name) => !!process.env[name]?.trim());
    return {
      ...state,
      tokenName,
      tokenConfigured: hasDbToken || hasEnvToken,
      logTail: manager.readHostingLog(data.botId),
    };
  });
