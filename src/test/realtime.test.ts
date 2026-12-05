import { describe, expect, it } from "vitest";

import { mergeFlows } from "@/lib/flow/merge";
import { peerColor, type PresenceUser, type RealtimeEvent } from "@/lib/realtime/protocol";
import {
  broadcast,
  closeConnection,
  connectionsOfUser,
  listPeers,
  openConnection,
  sendToUsers,
  updateCursor,
} from "@/lib/realtime/bus.server";
import type { CommandBlock, Flow } from "@/lib/flow";

function command(id: string, name: string, text = ""): CommandBlock {
  return {
    id,
    trigger: "command",
    name,
    description: "",
    blocks: [{ id: `${id}-msg`, type: "message", text }],
  };
}

function flow(commands: CommandBlock[]): Flow {
  return {
    commands,
    init: [],
    layout: Object.fromEntries(commands.map((c, i) => [c.id, { c: i * 4, r: 0 }])),
    initPos: { c: 0, r: 0 },
    standaloneBlocks: [],
    connections: [],
  };
}

describe("mergeFlows", () => {
  it("keeps edits made on only one side", () => {
    const base = flow([command("a", "start"), command("b", "help")]);
    const local = structuredClone(base);
    local.commands[0]!.description = "локальный";
    const remote = structuredClone(base);
    remote.commands[1]!.name = "support";

    const { flow: merged, conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(0);
    expect(merged.commands.map((c) => c.id)).toEqual(["a", "b"]);
    expect(merged.commands[0]!.description).toBe("локальный");
    expect(merged.commands[1]!.name).toBe("support");
  });

  it("adds blocks from both sides, keeping local order first", () => {
    const base = flow([command("a", "start")]);
    const local = structuredClone(base);
    local.commands.push(command("local", "mine"));
    const remote = structuredClone(base);
    remote.commands.push(command("remote", "theirs"));

    const { flow: merged } = mergeFlows(base, local, remote);
    expect(merged.commands.map((c) => c.id)).toEqual(["a", "local", "remote"]);
  });

  it("honours a deletion when the other side did not touch the block", () => {
    const base = flow([command("a", "start"), command("b", "help")]);
    const local = structuredClone(base);
    local.commands = local.commands.filter((c) => c.id !== "b");
    const remote = structuredClone(base);
    remote.commands[0]!.description = "изменено удалённо";

    const { flow: merged } = mergeFlows(base, local, remote);
    expect(merged.commands.map((c) => c.id)).toEqual(["a"]);
    expect(merged.commands[0]!.description).toBe("изменено удалённо");
    expect(merged.layout["b"]).toBeUndefined();
  });

  it("keeps the local block and reports a conflict when both sides edit it", () => {
    const base = flow([command("a", "start")]);
    const local = structuredClone(base);
    local.commands[0]!.description = "local";
    const remote = structuredClone(base);
    remote.commands[0]!.description = "remote";

    const { flow: merged, conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(1);
    expect(merged.commands[0]!.description).toBe("local");
  });

  it("treats differently ordered but equal blocks as unchanged", () => {
    const base = flow([command("a", "start")]);
    const local = structuredClone(base);
    const remote: Flow = {
      ...structuredClone(base),
      commands: [
        {
          blocks: [{ text: "", type: "message", id: "a-msg" }],
          description: "",
          name: "start",
          trigger: "command",
          id: "a",
        },
      ],
    };
    const { conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(0);
  });

  it("merges layouts per block id", () => {
    const base = flow([command("a", "start"), command("b", "help")]);
    const local = structuredClone(base);
    local.layout["a"] = { c: 10, r: 4 };
    const remote = structuredClone(base);
    remote.layout["b"] = { c: 8, r: 2 };

    const { flow: merged } = mergeFlows(base, local, remote);
    expect(merged.layout["a"]).toEqual({ c: 10, r: 4 });
    expect(merged.layout["b"]).toEqual({ c: 8, r: 2 });
  });
});

describe("realtime bus", () => {
  function connect(botId: string, userId: string) {
    const received: RealtimeEvent[] = [];
    const conn = openConnection({
      botId,
      userId,
      name: userId,
      send: (event) => received.push(event),
    });
    return { conn, received };
  }

  it("sends hello to the newcomer and presence to the room", () => {
    const a = connect("bot-1", "user-a");
    expect(a.received[0]).toMatchObject({ type: "hello", self: { userId: "user-a" } });

    const b = connect("bot-1", "user-b");
    expect(b.received[0]).toMatchObject({ type: "hello", peers: expect.arrayContaining([]) });
    const presence = a.received.find((e) => e.type === "presence");
    expect(presence && presence.type === "presence" && presence.peers.length).toBe(2);
    expect(listPeers("bot-1")).toHaveLength(2);

    closeConnection(b.conn);
    expect(listPeers("bot-1")).toHaveLength(1);
    closeConnection(a.conn);
    expect(listPeers("bot-1")).toHaveLength(0);
  });

  it("broadcasts to every connection except the excluded one", () => {
    const a = connect("bot-2", "user-a");
    const b = connect("bot-2", "user-b");
    // a got one presence when b joined; the excluded broadcast does not reach a.
    const beforeA = a.received.filter((e) => e.type === "presence").length;
    const beforeB = b.received.filter((e) => e.type === "presence").length;
    broadcast("bot-2", { type: "presence", peers: [] }, a.conn.id);
    expect(a.received.filter((e) => e.type === "presence").length).toBe(beforeA);
    expect(b.received.filter((e) => e.type === "presence").length).toBe(beforeB + 1);
    closeConnection(a.conn);
    closeConnection(b.conn);
  });

  it("delivers private messages only to their participants", () => {
    const owner = connect("bot-4", "user-owner");
    const guest = connect("bot-4", "user-guest");
    const event: RealtimeEvent = {
      type: "chat",
      botId: "bot-4",
      message: {
        id: "m1",
        kind: "note",
        author_id: "user-owner",
        author_name: "owner",
        author_email: "owner@example.com",
        recipient_id: null,
        body: "private note",
        created_at: new Date().toISOString(),
      },
    };
    sendToUsers("bot-4", ["user-owner"], event);
    expect(owner.received.some((e) => e.type === "chat")).toBe(true);
    expect(guest.received.some((e) => e.type === "chat")).toBe(false);
    closeConnection(owner.conn);
    closeConnection(guest.conn);
  });

  it("stores cursors for all tabs of a user", () => {
    const a1 = connect("bot-3", "user-a");
    const a2 = connect("bot-3", "user-a");
    const updated = updateCursor("bot-3", "user-a", ["block-1"], { x: 12, y: 34 });
    expect(updated).toHaveLength(2);
    expect(updated[0]).toMatchObject({ selection: ["block-1"], pointer: { x: 12, y: 34 } });
    closeConnection(a1.conn);
    closeConnection(a2.conn);
    expect(updateCursor("bot-3", "user-a", [], null)).toEqual([]);
  });

  it("gives a user a stable color", () => {
    const peers: PresenceUser[] = listPeers("missing");
    expect(peers).toEqual([]);
    expect(peerColor("user-a")).toBe(peerColor("user-a"));
  });

  it("ignores operations on unknown rooms and repeated closes", () => {
    broadcast("missing", { type: "presence", peers: [] });
    sendToUsers("missing", ["user-a"], { type: "presence", peers: [] });
    const { conn } = connect("bot-5", "user-a");
    closeConnection(conn);
    closeConnection(conn);
    expect(listPeers("bot-5")).toEqual([]);
  });

  it("drops a dead stream instead of breaking the fan-out", () => {
    let fail = false;
    const dead = openConnection({
      botId: "bot-6",
      userId: "user-dead",
      name: "dead",
      send: () => {
        if (fail) throw new Error("stream closed");
      },
    });
    const alive = connect("bot-6", "user-alive");

    fail = true;
    broadcast("bot-6", { type: "presence", peers: [] });
    expect(listPeers("bot-6").map((p) => p.id)).toEqual([alive.conn.id]);

    fail = false;
    const deadAgain = openConnection({
      botId: "bot-6",
      userId: "user-dead-2",
      name: "dead2",
      send: () => {
        if (fail) throw new Error("stream closed");
      },
    });
    fail = true;
    sendToUsers("bot-6", ["user-dead-2", "user-alive"], { type: "presence", peers: [] });
    expect(connectionsOfUser("bot-6", "user-dead-2")).toEqual([]);
    expect(connectionsOfUser("bot-6", "user-alive")).toHaveLength(1);

    closeConnection(alive.conn);
    expect(dead.id).toBeTruthy();
    expect(deadAgain.id).toBeTruthy();
  });

  it("leaves other users' cursors untouched and lists connections per user", () => {
    const a = connect("bot-7", "user-a");
    const b = connect("bot-7", "user-b");
    const updated = updateCursor("bot-7", "user-a", ["blk"], null);
    expect(updated).toHaveLength(1);
    expect(listPeers("bot-7").find((p) => p.id === b.conn.id)?.selection).toEqual([]);
    expect(connectionsOfUser("bot-7", "user-a")).toHaveLength(1);
    expect(connectionsOfUser("bot-7", "nobody")).toEqual([]);
    closeConnection(a.conn);
    closeConnection(b.conn);
  });
});
