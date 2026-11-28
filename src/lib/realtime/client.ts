/**
 * Browser side of the realtime transport.
 *
 * One `EventSource` per bot is shared by every subscriber on the page (the chat
 * pane and the canvas), so a bot opened in several places still holds a single
 * stream. Cursor/selection updates travel the other way through a throttled
 * server function — EventSource is one-way, and a server function keeps the
 * CSRF protection the rest of the app relies on.
 */
import { publishEditorPresence } from "@/lib/realtime";
import type { RealtimeEvent } from "./protocol";

type Handler = (event: RealtimeEvent) => void;

type Room = {
  source: EventSource;
  handlers: Set<Handler>;
};

const rooms = new Map<string, Room>();

/** Opens (or reuses) the stream of a bot room. Returns the unsubscribe function. */
export function subscribeRealtime(botId: string, handler: Handler): () => void {
  if (typeof window === "undefined") return () => {};
  let room = rooms.get(botId);
  if (!room) {
    const source = new EventSource(`/api/realtime?botId=${encodeURIComponent(botId)}`);
    const entry: Room = { source, handlers: new Set() };
    source.onmessage = (message) => {
      let event: RealtimeEvent;
      try {
        event = JSON.parse(message.data) as RealtimeEvent;
      } catch {
        return;
      }
      for (const h of [...entry.handlers]) h(event);
    };
    source.onerror = () => {
      // While CONNECTING the browser retries on its own. CLOSED means it gave
      // up (e.g. the session expired): drop the room so the next subscriber
      // opens a fresh stream instead of reusing a dead one.
      if (source.readyState === EventSource.CLOSED) rooms.delete(botId);
    };
    rooms.set(botId, entry);
    room = entry;
  }
  room.handlers.add(handler);
  return () => {
    const current = rooms.get(botId);
    if (!current) return;
    current.handlers.delete(handler);
    if (current.handlers.size === 0) {
      current.source.close();
      rooms.delete(botId);
    }
  };
}

type PresencePayload = { selection: string[]; pointer: { x: number; y: number } | null };

const PRESENCE_INTERVAL_MS = 120;
const pending = new Map<
  string,
  { payload: PresencePayload; lastSentKey: string; lastSentAt: number; timer: number | null }
>();

/**
 * Throttles cursor/selection publishing per bot: at most one request per
 * `PRESENCE_INTERVAL_MS`, always sending the latest position, and nothing at all
 * when the payload did not change.
 */
export function publishPresence(botId: string, payload: PresencePayload): void {
  if (typeof window === "undefined") return;
  const key = `${payload.selection.join(",")}|${payload.pointer?.x ?? ""},${payload.pointer?.y ?? ""}`;
  let state = pending.get(botId);
  if (!state) {
    state = { payload, lastSentKey: "", lastSentAt: 0, timer: null };
    pending.set(botId, state);
  }
  state.payload = payload;
  if (state.timer !== null) return;

  const elapsed = Date.now() - state.lastSentAt;
  const delay = Math.max(0, PRESENCE_INTERVAL_MS - elapsed);
  state.timer = window.setTimeout(() => {
    const current = pending.get(botId);
    if (!current) return;
    current.timer = null;
    const nextKey = `${current.payload.selection.join(",")}|${current.payload.pointer?.x ?? ""},${current.payload.pointer?.y ?? ""}`;
    if (nextKey === current.lastSentKey) return;
    current.lastSentKey = nextKey;
    current.lastSentAt = Date.now();
    void publishEditorPresence({ data: { botId, ...current.payload } }).catch(() => {
      // Presence is best-effort: a failed heartbeat must never surface as an error.
    });
  }, delay);
}
