/**
 * In-process realtime rooms for one bot project.
 *
 * The app runs as a single Node server process backed by SQLite, so an
 * in-memory fan-out is enough: every SSE connection registers here under its
 * bot id, and any save/chat/cursor event is pushed to the other connections of
 * that room immediately. No extra infrastructure (Redis, websocket server) is
 * involved; a multi-process deployment would need a shared bus instead.
 */
import { randomUUID } from "node:crypto";

import { peerColor, type PresenceUser, type RealtimeEvent } from "./protocol";

export type RealtimeConnection = {
  /** Unique per connection (a user may hold several tabs). */
  id: string;
  botId: string;
  userId: string;
  name: string;
  color: string;
  selection: string[];
  pointer: { x: number; y: number } | null;
  send: (event: RealtimeEvent) => void;
};

const rooms = new Map<string, Map<string, RealtimeConnection>>();

function room(botId: string): Map<string, RealtimeConnection> {
  let r = rooms.get(botId);
  if (!r) {
    r = new Map();
    rooms.set(botId, r);
  }
  return r;
}

function toPeer(conn: RealtimeConnection): PresenceUser {
  return {
    id: conn.id,
    userId: conn.userId,
    name: conn.name,
    color: conn.color,
    selection: [...conn.selection],
    pointer: conn.pointer ? { ...conn.pointer } : null,
  };
}

/** Connections currently inside a room. */
export function listPeers(botId: string): PresenceUser[] {
  return [...room(botId).values()].map(toPeer);
}

/** Registers a new SSE connection and announces it to the room. */
export function openConnection(opts: {
  botId: string;
  userId: string;
  name: string;
  send: (event: RealtimeEvent) => void;
}): RealtimeConnection {
  const conn: RealtimeConnection = {
    id: randomUUID(),
    botId: opts.botId,
    userId: opts.userId,
    name: opts.name,
    color: peerColor(opts.userId),
    selection: [],
    pointer: null,
    send: opts.send,
  };
  const peers = room(conn.botId);
  peers.set(conn.id, conn);
  conn.send({
    type: "hello",
    self: { userId: conn.userId, name: conn.name, color: conn.color },
    peers: [...peers.values()].map(toPeer),
  });
  broadcast(conn.botId, { type: "presence", peers: listPeers(conn.botId) }, conn.id);
  return conn;
}

/** Removes a connection (client disconnect / stream cancel) and updates presence. */
export function closeConnection(conn: RealtimeConnection): void {
  const peers = rooms.get(conn.botId);
  if (!peers || !peers.delete(conn.id)) return;
  if (peers.size === 0) rooms.delete(conn.botId);
  else broadcast(conn.botId, { type: "presence", peers: listPeers(conn.botId) });
}

/**
 * Sends an event to every connection of a room. `exceptConnectionId` skips the
 * sender (presence broadcasts) — payload events like chat/flow are delivered to
 * the sender too, where the client dedupes by id.
 */
export function broadcast(botId: string, event: RealtimeEvent, exceptConnectionId?: string): void {
  const peers = rooms.get(botId);
  if (!peers) return;
  for (const conn of [...peers.values()]) {
    if (conn.id === exceptConnectionId) continue;
    try {
      conn.send(event);
    } catch {
      // A dead stream must not break the fan-out for everybody else.
      closeConnection(conn);
    }
  }
}

/**
 * Sends an event only to the connections of the given users — used for private
 * chat kinds (own notes, direct messages) that must never reach the whole room.
 */
export function sendToUsers(botId: string, userIds: readonly string[], event: RealtimeEvent): void {
  const peers = rooms.get(botId);
  if (!peers) return;
  const targets = new Set(userIds);
  for (const conn of [...peers.values()]) {
    if (!targets.has(conn.userId)) continue;
    try {
      conn.send(event);
    } catch {
      closeConnection(conn);
    }
  }
}

/**
 * Stores a peer's cursor/selection and returns the updated entries (one per
 * open tab of that user). Everything is updated: a cursor move made in one tab
 * is the user's current cursor for the whole room.
 */
export function updateCursor(
  botId: string,
  userId: string,
  selection: string[],
  pointer: { x: number; y: number } | null,
): PresenceUser[] {
  const peers = rooms.get(botId);
  if (!peers) return [];
  const updated: PresenceUser[] = [];
  for (const conn of peers.values()) {
    if (conn.userId !== userId) continue;
    conn.selection = selection;
    conn.pointer = pointer;
    updated.push(toPeer(conn));
  }
  return updated;
}

/** Connections of one user in a room (used to publish from a server function). */
export function connectionsOfUser(botId: string, userId: string): RealtimeConnection[] {
  return [...room(botId).values()].filter((conn) => conn.userId === userId);
}
