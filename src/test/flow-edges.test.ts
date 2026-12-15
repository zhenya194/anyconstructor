import { describe, expect, it } from "vitest";

import { snapshotBlocks } from "@/lib/flow/clone";
import { diffFlows } from "@/lib/flow-diff";
import { mergeFlows } from "@/lib/flow/merge";
import { getCommandBlocks, type Block, type CommandBlock, type Flow } from "@/lib/flow";

const cmd = (id: string, name: string, blocks: Block[] = []): CommandBlock => ({
  id,
  trigger: "command",
  name,
  description: "",
  blocks,
});

const msg = (id: string, text = ""): Block => ({ id, type: "message", text });

const flow = (commands: CommandBlock[], extra: Partial<Flow> = {}): Flow => ({
  commands,
  init: [],
  layout: {},
  initPos: { c: 0, r: 0 },
  ...extra,
});

describe("mergeFlows: one-sided deletions", () => {
  it("restores a block deleted locally but edited remotely, reporting a conflict", () => {
    const base = flow([cmd("a", "start"), cmd("b", "help", [msg("b1", "old")])]);
    const local = flow([cmd("a", "start")]);
    const remote = structuredClone(base);
    remote.commands[1]!.blocks[0] = msg("b1", "remote edit");

    const { flow: merged, conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(1);
    expect(merged.commands.map((c) => c.id)).toEqual(["a", "b"]);
    expect(merged.commands[1]!.blocks[0]!.id).toBe("b1");
  });

  it("drops a block deleted locally and untouched remotely", () => {
    const base = flow([cmd("a", "start"), cmd("b", "help")]);
    const local = flow([cmd("a", "start")]);
    const remote = structuredClone(base);

    const { flow: merged, conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(0);
    expect(merged.commands.map((c) => c.id)).toEqual(["a"]);
  });

  it("handles blocks missing on both sides and flat id collection", () => {
    const base = flow([cmd("a", "start", [msg("m1", "x")])], {
      init: [{ id: "i1", type: "commands_menu", all: true, commands: [] }],
      standaloneBlocks: [msg("s1", "standalone")],
    });
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.commands[0]!.blocks = [];
    remote.commands[0]!.blocks = [];

    const { flow: merged, conflicts } = mergeFlows(base, local, remote);
    expect(conflicts).toBe(0);
    expect(merged.commands[0]!.blocks).toEqual([]);
    expect(merged.init.map((b) => b.id)).toEqual(["i1"]);
    expect(merged.standaloneBlocks?.map((b) => b.id)).toEqual(["s1"]);
  });
});

describe("snapshotBlocks", () => {
  it("copies init, standalone and nested command blocks", () => {
    const nested: Block = {
      id: "admin",
      type: "admin_if",
      permission: "settings",
      blocks: [msg("inner", "deep")],
    };
    const f = flow([cmd("a", "start", [nested])], {
      init: [{ id: "i1", type: "commands_menu", all: true, commands: [] }],
      standaloneBlocks: [msg("s1", "standalone")],
    });

    const items = snapshotBlocks(f, ["i1", "s1", "inner"]);
    expect(items).toEqual([
      {
        kind: "init",
        block: { id: "i1", type: "commands_menu", all: true, commands: [] },
      },
      { kind: "block", block: msg("s1", "standalone") },
      { kind: "block", block: msg("inner", "deep") },
    ]);
    expect(snapshotBlocks(f, ["missing"])).toEqual([]);
  });
});

describe("diffFlows", () => {
  const f = flow([cmd("a", "", [msg("m1")]), cmd("b", "help")]);

  it("labels nameless commands by id and reports removals", () => {
    const after = flow([cmd("c", "")]);
    const diff = diffFlows(f, after);
    expect(diff.commands.removed.map((c) => c.id)).toEqual(["a", "b"]);
    expect(diff.commands.added[0]).toEqual({ id: "c", label: "c" });
    expect(diff.hasChanges).toBe(true);
  });

  it("reports nothing for identical flows", () => {
    const diff = diffFlows(f, structuredClone(f));
    expect(diff.hasChanges).toBe(false);
  });
});

describe("getCommandBlocks: connection ordering", () => {
  it("ignores self-references, duplicate edges and unreachable strips", () => {
    const b = msg("b", "body");
    const s1 = msg("s1", "standalone one");
    const s2 = msg("s2", "standalone two");
    const s3 = msg("s3", "standalone three");
    const command = cmd("c", "start", [b]);
    const f = flow([command], {
      standaloneBlocks: [s1, s2, s3],
      connections: [
        { id: "e1", fromId: "b", toId: "b" },
        { id: "e2", fromId: "b", toId: "s1" },
        { id: "e3", fromId: "b", toId: "s1" },
        { id: "e4", fromId: "s2", toId: "s3" },
      ],
    });

    const blocks = getCommandBlocks(command, f);
    expect(blocks.map((x) => x.id)).toEqual(["b", "s1"]);
  });

  it("returns the plain block list when no connections exist", () => {
    const command = cmd("c", "start", [msg("b")]);
    expect(getCommandBlocks(command, flow([command])).map((x) => x.id)).toEqual(["b"]);
  });

  it("takes a command that only exists on the remote side", () => {
    const remote = cmd("r", "help");
    const result = mergeFlows(flow([]), flow([]), flow([remote]));
    expect(result.flow.commands.map((c) => c.id)).toEqual(["r"]);
    expect(result.conflicts).toBe(0);
  });

  it("takes initPos from remote when local position is untouched", () => {
    const base = flow([cmd("a", "start")]);
    const local = flow([cmd("a", "start")]);
    const remote = flow([cmd("a", "start")], { initPos: { c: 5, r: 6 } });
    expect(mergeFlows(base, local, remote).flow.initPos).toEqual({ c: 5, r: 6 });
    const moved = flow([cmd("a", "start")], { initPos: { c: 1, r: 1 } });
    expect(mergeFlows(base, moved, remote).flow.initPos).toEqual({ c: 1, r: 1 });
  });

  it("drops undefined layout cells instead of resurrecting them", () => {
    const base = flow([cmd("a", "start")]);
    const local = flow([cmd("a", "start")], {
      layout: { a: undefined } as unknown as Flow["layout"],
    });
    const remote = flow([cmd("a", "start")], {
      layout: { a: undefined } as unknown as Flow["layout"],
    });
    expect(mergeFlows(base, local, remote).flow.layout).toEqual({});
  });
});
