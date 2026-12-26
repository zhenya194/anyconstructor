import { createServerFn } from "@tanstack/react-start";

import { appError } from "./errors";

export type PresenceInput = {
  botId: string;
  selection: string[];
  pointer: { x: number; y: number } | null;
};

const MAX_SELECTION = 100;

function parsePresence(input: unknown): PresenceInput {
  const i = input as { botId?: unknown; selection?: unknown; pointer?: unknown } | null;
  const botId = i?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");

  const selection = Array.isArray(i?.selection)
    ? i.selection
        .filter((id): id is string => typeof id === "string" && id.length > 0)
        .slice(0, MAX_SELECTION)
    : [];

  let pointer: { x: number; y: number } | null = null;
  const raw = i?.pointer as { x?: unknown; y?: unknown } | null | undefined;
  if (raw && typeof raw.x === "number" && typeof raw.y === "number") {
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
      pointer = { x: Math.round(raw.x), y: Math.round(raw.y) };
    }
  }
  return { botId, selection, pointer };
}

/**
 * Publishes the editor cursor/selection of the current user into the bot room.
 * Called on a throttle by the canvas; readers of the room render remote cursors
 * and selection rings from these updates.
 */
export const publishEditorPresence = createServerFn({ method: "POST" })
  .validator(parsePresence)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const access = db.requireBotAccess(user.id, data.botId);
    // Read-only collaborators have nothing to point at.
    if (access.role === "viewer") return { ok: true };
    const bus = await import("./realtime/bus.server");
    for (const peer of bus.updateCursor(data.botId, user.id, data.selection, data.pointer)) {
      bus.broadcast(data.botId, { type: "cursor", botId: data.botId, peer });
    }
    return { ok: true };
  });
