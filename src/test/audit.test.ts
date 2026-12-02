import { describe, expect, it } from "vitest";

import { summarizeFlowChange } from "@/lib/audit";
import type { Block, CommandBlock, Flow } from "@/lib/flow";

function command(id: string, name: string, blocks: Block[]): CommandBlock {
  return { id, trigger: "command", name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[]): Flow {
  return { commands, init: [], layout: {}, initPos: { c: 0, r: 0 } };
}

const message = (id: string, text: string): Block => ({ id, type: "message", text });

describe("summarizeFlowChange", () => {
  it("detects added, removed and edited commands with block counts", () => {
    const before = makeFlow([
      command("c1", "start", [message("b1", "Привет")]),
      command("c2", "old", [message("b2", "Старое")]),
    ]);
    const after = makeFlow([
      command("c1", "start", [message("b1", "Привет!"), message("b3", "Ещё")]),
      command("c3", "new", [message("b4", "Новое")]),
    ]);

    const summary = summarizeFlowChange(before, after);

    expect(summary.changed).toBe(true);
    expect(summary.commandsBefore).toBe(2);
    expect(summary.commandsAfter).toBe(2);
    expect(summary.blocksBefore).toBe(2);
    expect(summary.blocksAfter).toBe(3);
    expect(summary.addedCommands).toEqual(["new"]);
    expect(summary.removedCommands).toEqual(["old"]);
    expect(summary.editedCommands).toEqual(["start"]);
  });

  it("ignores layout-only changes", () => {
    const commands = [command("c1", "start", [message("b1", "Привет")])];
    const before = makeFlow(commands);
    const after: Flow = {
      ...makeFlow(commands),
      layout: { b1: { c: 5, r: 3 } },
    };

    expect(summarizeFlowChange(before, after).changed).toBe(false);
  });

  it("marks init changes", () => {
    const before = makeFlow([command("c1", "start", [])]);
    const after: Flow = {
      ...makeFlow([command("c1", "start", [])]),
      init: [{ id: "i1", type: "commands_menu", all: true, commands: [] }],
    };

    const summary = summarizeFlowChange(before, after);

    expect(summary.changed).toBe(true);
    expect(summary.initChanged).toBe(true);
    expect(summary.blocksAfter).toBe(1);
  });

  it("detects edits to standalone blocks and connections", () => {
    const base = makeFlow([command("c1", "start", [])]);
    const withStandalone: Flow = {
      ...base,
      standaloneBlocks: [message("s1", "hi")],
    };

    const added = summarizeFlowChange(base, withStandalone);
    expect(added.changed).toBe(true);
    expect(added.blocksAfter).toBe(1);

    const edited = summarizeFlowChange(withStandalone, {
      ...withStandalone,
      standaloneBlocks: [message("s1", "bye")],
    });
    expect(edited.changed).toBe(true);

    const wired = summarizeFlowChange(withStandalone, {
      ...withStandalone,
      connections: [{ id: "e1", fromId: "c1", toId: "s1" }],
    });
    expect(wired.changed).toBe(true);
  });
});
