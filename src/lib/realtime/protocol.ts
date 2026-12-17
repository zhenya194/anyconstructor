/**
 * Shared realtime protocol (client + server).
 *
 * The transport is Server-Sent Events: one stream per bot room, opened by
 * `GET /api/realtime?botId=…`. Everything the browser sends (chat messages,
 * flow saves, cursor moves) goes through regular server functions, so the CSRF
 * middleware still guards it; those handlers then publish an event to the room.
 */

export type RealtimeChatKind = "team" | "note" | "direct";

/** A chat message as delivered to the room (no per-viewer `mine` flag). */
export type RealtimeChatMessage = {
  id: string;
  kind: RealtimeChatKind;
  author_id: string;
  author_name: string;
  author_email: string;
  recipient_id: string | null;
  body: string;
  created_at: string;
};

/** One open SSE connection inside a bot room. */
export type PresenceUser = {
  /** Connection id — a user with two tabs has two entries. */
  id: string;
  userId: string;
  name: string;
  /** Stable per-user color used for cursors and selection rings. */
  color: string;
  /** Ids of the blocks this peer has selected. */
  selection: string[];
  /** Pointer position in canvas (plane) coordinates, or null. */
  pointer: { x: number; y: number } | null;
};

export type RealtimeEvent =
  | {
      type: "hello";
      self: { userId: string; name: string; color: string };
      peers: PresenceUser[];
    }
  | { type: "presence"; peers: PresenceUser[] }
  | { type: "chat"; botId: string; message: RealtimeChatMessage }
  | {
      type: "chat-delete";
      botId: string;
      id: string;
      kind: RealtimeChatKind;
      authorId: string;
      recipientId: string | null;
    }
  | {
      type: "flow";
      botId: string;
      flow: unknown;
      /** Revision the saved flow received; the client uses it as its new base. */
      updatedAt: string;
      userId: string;
      userName: string;
    }
  | { type: "cursor"; botId: string; peer: PresenceUser };

const CURSOR_COLORS = [
  "#e11d48",
  "#2563eb",
  "#16a34a",
  "#d97706",
  "#9333ea",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#4f46e5",
];

/** Deterministic cursor color for a user id. */
export function peerColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length]!;
}
