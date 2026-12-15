import { describe, expect, it } from "vitest";

import type { Block, CommandBlock, Flow } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";
import {
  clearJournalEvents,
  getJournalEvents,
  recordJournalEvent,
  subscribeJournalEvents,
  type SimJournalEvent,
} from "@/lib/simulator/journal";

function command(id: string, name: string, blocks: Block[]): CommandBlock {
  return { id, trigger: "command", name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[]): Flow {
  return { commands, init: [], layout: {}, initPos: { c: 0, r: 0 } };
}

describe("journal store", () => {
  it("creates a listener set for a new bot and drops it after the last unsubscribe", () => {
    const botId = "journal-listeners-test";
    let calls = 0;
    const unsubA = subscribeJournalEvents(botId, () => {
      calls += 1;
    });
    const unsubB = subscribeJournalEvents(botId, () => {});
    unsubA();
    unsubB();
    // The second unsubscribe removed the empty set, so a later double
    // unsubscribe hits the missing-set guard.
    expect(() => unsubB()).not.toThrow();
    recordJournalEvent(botId, {
      id: "x",
      ts: 1,
      kind: "reset",
      actorId: null,
      command: null,
      blockType: null,
      blockId: null,
      text: "t",
      tone: "info",
    });
    expect(calls).toBe(0);
    const unsubC = subscribeJournalEvents(botId, () => {
      calls += 1;
    });
    recordJournalEvent(botId, {
      id: "y",
      ts: 2,
      kind: "reset",
      actorId: null,
      command: null,
      blockType: null,
      blockId: null,
      text: "t",
      tone: "info",
    });
    expect(calls).toBe(1);
    unsubC();
  });

  it("caps the per-bot history at 400 events, dropping the oldest", () => {
    const botId = "journal-cap-test";
    clearJournalEvents(botId);
    for (let i = 0; i < 401; i++) {
      recordJournalEvent(botId, {
        id: `e${i}`,
        ts: i,
        kind: "note",
        actorId: null,
        command: null,
        blockType: null,
        blockId: null,
        text: `${i}`,
        tone: "info",
      });
    }
    const events = getJournalEvents(botId);
    expect(events).toHaveLength(400);
    expect(events[0]!.id).toBe("e1");
    expect(events.at(-1)!.id).toBe("e400");
  });

  it("unsubscribes idempotently once the bot has no listeners", () => {
    const botId = "journal-unsubscribe-test";
    const unsubscribe = subscribeJournalEvents(botId, () => {});
    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
  });

  it("notifies subscribers and clears per bot", () => {
    const botId = "journal-store-test";
    let calls = 0;
    const unsubscribe = subscribeJournalEvents(botId, () => {
      calls += 1;
    });
    const event: SimJournalEvent = {
      id: "e1",
      ts: Date.now(),
      kind: "reset",
      actorId: null,
      command: null,
      blockType: null,
      blockId: null,
      text: "",
      tone: "info",
    };

    recordJournalEvent(botId, event);
    expect(getJournalEvents(botId)).toEqual([event]);
    expect(calls).toBe(1);

    clearJournalEvents(botId);
    expect(getJournalEvents(botId)).toEqual([]);
    expect(calls).toBe(2);

    unsubscribe();
    recordJournalEvent(botId, event);
    expect(calls).toBe(2);
  });
});

describe("FlowSimulator journal events", () => {
  it("reports command runs, block triggers and execution errors", async () => {
    const flow = makeFlow([
      command("c1", "start", [
        { id: "b1", type: "message", text: "Привет" },
        { id: "b2", type: "db_get", table: "missing", column: "", conditions: [], variable: "v" },
      ]),
    ]);
    const events: SimJournalEvent[] = [];
    const engine = new FlowSimulator("telegram", {
      delayScale: 0,
      onEvent: (event) => events.push(event),
    });
    engine.restart(flow);
    await engine.sendText(flow, "/start");

    expect(events.some((e) => e.kind === "reset")).toBe(true);
    expect(events.some((e) => e.kind === "command" && e.command?.name === "start")).toBe(true);
    expect(
      events.some((e) => e.kind === "block" && e.blockType === "message" && e.blockId === "b1"),
    ).toBe(true);
    expect(events.some((e) => e.kind === "note" && e.tone === "error")).toBe(true);
    // Block events carry the command they ran in.
    const block = events.find((e) => e.kind === "block" && e.blockId === "b1");
    expect(block?.command?.name).toBe("start");
  });

  it("attributes events to the selected tester", async () => {
    const flow = makeFlow([command("c1", "start", [{ id: "b1", type: "message", text: "ok" }])]);
    const events: SimJournalEvent[] = [];
    const engine = new FlowSimulator("telegram", {
      delayScale: 0,
      onEvent: (event) => events.push(event),
    });
    engine.restart(flow);
    engine.testerId = "admin-1";
    await engine.sendText(flow, "/start");

    expect(events.some((e) => e.actorId === "admin-1" && e.kind === "command")).toBe(true);
  });
});
