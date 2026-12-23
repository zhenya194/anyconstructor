/**
 * Bot hosting: server functions that start/stop the generated Python bot on the
 * server and expose its live status. The process manager itself lives in
 * hosting.server.ts (Node-only) and is reached through dynamic imports.
 */
import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { checkFlowSize } from "./bots";
import { MAX_SECRETS_PER_BOT, parseFlow, flowSecretRefs, type Flow } from "./flow";
import { HOSTING_START_LIMIT } from "./auth-rate";
import { assertHostedBotQuota } from "./user-admin";
import { HOSTING_SAMPLE_RETENTION_MS, type HostingSample } from "./hosting-uptime";

export type HostingStatus = "stopped" | "starting" | "running" | "error";

/** How updates reach the bot: long polling (default) or a Telegram webhook. */
export type HostingMode = "polling" | "webhook";

/** Result of the latest platform liveness probe. */
export type HostingHealth = {
  ok: boolean | null;
  checkedAt: string | null;
  error: string | null;
  /** Consecutive failed probes; resets on success. */
  failures: number;
};

/** One recorded hosting alert (owner notification / monitoring). */
export type HostingAlert = {
  id: string;
  kind: "down" | "unhealthy" | "recovered" | "restart_gave_up" | "resource_limit";
  severity: "info" | "warning" | "error";
  message: string;
  createdAt: string;
};

/** Status fields produced by the process manager (token/log are added by the server fns). */
export type HostingRuntimeState = {
  status: HostingStatus;
  pid: number | null;
  startedAt: string | null;
  stoppedAt: string | null;
  lastError: string | null;
  /** Saved version being hosted; null = the live (current) flow. */
  versionId: string | null;
  mode: HostingMode;
  /** Lifetime restarts, for the owner-facing status panel. */
  restarts: number;
  health: HostingHealth;
};

export type HostingState = HostingRuntimeState & {
  /** Name of the hosted snapshot when `versionId` is set. */
  versionName: string | null;
  /** Secret name the platform reads the token from (BOT_TOKEN / DISCORD_TOKEN). */
  tokenName: string;
  /** Whether the bot already has a stored token secret. */
  tokenConfigured: boolean;
  /** Last lines of the hosted process output (may be empty). */
  logTail: string;
  /** Newest hosting alerts (crashes, unhealthy probes, recoveries). */
  alerts: HostingAlert[];
};

/** Exponential backoff for a crashed bot: 2s, 4s, 8s… capped at one minute. */
export const RESTART_BASE_MS = 2_000;
export const RESTART_MAX_MS = 60_000;

export function restartDelayMs(attempt: number): number {
  const n = Math.max(0, Math.floor(attempt));
  return Math.min(RESTART_MAX_MS, RESTART_BASE_MS * 2 ** n);
}

export type HostingResourceLimits = {
  /** Resident memory ceiling for one bot process, in MiB. */
  memoryMb: number;
  /** Sustained CPU ceiling as a percent of one core (averaged over a sample window). */
  cpuPercent: number;
};

/** Requested delivery mode, normalized for a platform (Discord has no webhook mode here). */
export function normalizeHostingMode(mode: unknown, platform: string): HostingMode {
  return mode === "webhook" && platform !== "discord" ? "webhook" : "polling";
}

/**
 * Per-platform defaults. discord.py keeps a gateway connection plus guild
 * caches, so it gets more headroom than an aiogram long-polling bot.
 */
export function defaultResourceLimits(platform: string): HostingResourceLimits {
  return platform === "discord"
    ? { memoryMb: 384, cpuPercent: 80 }
    : { memoryMb: 192, cpuPercent: 80 };
}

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

type StartInput = {
  botId: string;
  flow?: unknown;
  token?: string;
  versionId?: string;
  mode: "polling" | "webhook";
};

function parseStart(input: unknown): StartInput {
  const i = input as {
    botId?: unknown;
    flow?: unknown;
    token?: unknown;
    versionId?: unknown;
    mode?: unknown;
  } | null;
  const { botId } = parseBotId(i);
  const token = normalizeHostingToken(i?.token);
  const mode = normalizeHostingMode(i?.mode, "telegram");
  // Hosting a saved version ignores the editor flow: the server reads it from
  // the versions table, so an old snapshot runs as it was saved.
  const versionId = typeof i?.versionId === "string" && i.versionId ? i.versionId : undefined;
  if (versionId) {
    return token === undefined ? { botId, versionId, mode } : { botId, versionId, token, mode };
  }
  checkFlowSize(i?.flow);
  return token === undefined
    ? { botId, flow: i?.flow, mode }
    : { botId, flow: i?.flow, token, mode };
}

/** Maps persisted alerts to the client-facing shape. */
function alertsFor(db: typeof import("./db.server"), botId: string): HostingAlert[] {
  return db.listBotHostingAlerts(botId, 20).map((alert) => ({
    id: alert.id,
    kind: alert.kind,
    severity: alert.severity,
    message: alert.message,
    createdAt: alert.created_at,
  }));
}

/** Adds the snapshot name of the hosted version to the state payload. */
function withVersionName(
  db: typeof import("./db.server"),
  botId: string,
  state: HostingRuntimeState & { tokenName: string; tokenConfigured: boolean; logTail: string },
): HostingState {
  return {
    ...state,
    versionName: state.versionId ? db.getBotVersionName(botId, state.versionId) : null,
    alerts: alertsFor(db, botId),
  };
}

/** Uptime history returned for the journal status view. */
export type HostingHistory = {
  samples: HostingSample[];
};

export const getBotHosting = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const access = db.requireBotAccess(user.id, data.botId);
    const canHost = access.role === "owner" || access.permissions.host;
    const manager = await import("./hosting.server");
    const state = await manager.readHostingState(data.botId);
    const tokenName = hostingTokenName(access.bot.platform);
    const candidates = hostingTokenCandidates(access.bot.platform);
    const storedSecrets = db.listBotSecrets(data.botId);
    const hasDbToken = storedSecrets.some((s) => candidates.includes(s.name));
    const full = withVersionName(db, data.botId, {
      ...state,
      tokenName,
      tokenConfigured: hasDbToken,
      // Process output can contain the bot token (e.g. Telegram API errors include
      // it in the URL), so only users allowed to start the bot may read it.
      logTail: canHost ? await manager.readHostingLog(data.botId) : "",
    });
    if (canHost) return full;
    // Crash reports and alerts quote the process log too, so hide those fields
    // from users who may not host.
    return {
      ...full,
      lastError: null,
      alerts: [],
      health: { ...full.health, error: null },
    };
  });

export const getBotHostingHistory = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<HostingHistory> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    // Any collaborator with access to the bot may read its status history:
    // snapshots contain no secrets or error text, only the runtime state.
    db.requireBotAccess(user.id, data.botId);
    const since = new Date(Date.now() - HOSTING_SAMPLE_RETENTION_MS).toISOString();
    const rows = db.listBotHostingSamples(data.botId, since);
    return {
      samples: rows.map((row) => ({
        status: row.status as HostingStatus,
        healthOk: row.health_ok === null ? null : row.health_ok === 1,
        createdAt: row.created_at,
      })),
    };
  });

export const startBotHosting = createServerFn({ method: "POST" })
  .validator(parseStart)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const { bot } = db.requireBotCapability(user.id, data.botId, "host");
    const platform = bot.platform === "discord" ? "discord" : "telegram";
    const tokenName = hostingTokenName(platform);
    const candidates = hostingTokenCandidates(platform);

    // A token entered in the dialog is stored as a regular encrypted secret, so
    // later starts reuse it and the download dialog can see it too. The same
    // per-bot cap as saveBotSecret applies here: a new token secret must not
    // sneak past the limit.
    if (data.token) {
      const secrets = db.listBotSecrets(bot.id);
      if (!secrets.some((s) => s.name === tokenName) && secrets.length >= MAX_SECRETS_PER_BOT) {
        throw appError("tooManySecrets", MAX_SECRETS_PER_BOT);
      }
      db.upsertBotSecret(bot.id, tokenName, data.token);
    }

    // Resolve token: explicit param -> stored encrypted secrets.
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
    if (!token) throw appError("hostingTokenRequired", tokenName);

    const manager = await import("./hosting.server");
    db.enforceRateLimit(`hosting-start:${user.id}`, HOSTING_START_LIMIT);

    // Deployment-wide hosted-bot allowance from .env. The bot being (re)started
    // does not take a slot, so restarting a running bot always works.
    const { maxHostedBotsPerUser } = await import("./user-limits.server");
    assertHostedBotQuota(db.countUserHostedBots(user.id, bot.id), maxHostedBotsPerUser());

    // A saved version runs exactly as it was snapshotted; the current flow comes
    // from the editor (even if autosave lagged) and replaces the saved draft.
    let flow: Flow;
    let versionId: string | null = null;
    if (data.versionId) {
      const version = db.getBotVersion(bot.id, data.versionId);
      if (!version) throw appError("versionNotFound");
      flow = parseFlow(version.flow);
      versionId = version.id;
    } else {
      flow = parseFlow(data.flow);
      db.updateBotFlow(user.id, bot.id, flow);
    }

    const secretRefs = flowSecretRefs(flow);
    const secretValues = db.getBotSecretValues(bot.id, secretRefs);

    await manager.startHosting({
      botId: bot.id,
      userId: user.id,
      botName: bot.name,
      platform,
      flow,
      tokenName,
      token,
      secretValues,
      versionId,
      mode: platform === "discord" ? "polling" : data.mode,
    });

    const state = await manager.readHostingState(bot.id);
    return withVersionName(db, bot.id, {
      ...state,
      tokenName,
      tokenConfigured: true,
      logTail: await manager.readHostingLog(bot.id),
    });
  });

export const stopBotHosting = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<HostingState> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const { bot } = db.requireBotCapability(user.id, data.botId, "host");
    const manager = await import("./hosting.server");
    await manager.stopHosting(data.botId);
    const state = await manager.readHostingState(data.botId);
    const tokenName = hostingTokenName(bot.platform);
    const candidates = hostingTokenCandidates(bot.platform);
    const storedSecrets = db.listBotSecrets(data.botId);
    const hasDbToken = storedSecrets.some((s) => candidates.includes(s.name));
    return withVersionName(db, data.botId, {
      ...state,
      tokenName,
      tokenConfigured: hasDbToken,
      logTail: await manager.readHostingLog(data.botId),
    });
  });
