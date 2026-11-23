/**
 * Structural diff between two flows, used by the review step of AI edits and
 * version restores. Layout is ignored on purpose: the editor re-lays blocks out,
 * so a cell change is not a change the user should review.
 */
import { nestedBlocks, type Block, type Flow, type InitBlock } from "./flow";

export type FlowCommandRef = { id: string; label: string };

export type FlowChangeSummary = {
  commands: {
    added: FlowCommandRef[];
    removed: FlowCommandRef[];
    changed: FlowCommandRef[];
  };
  /** Blocks inside commands and standalone canvas blocks, counted recursively. */
  blocks: { added: number; removed: number; changed: number };
  init: { added: number; removed: number; changed: number };
  hasChanges: boolean;
};

function commandLabel(c: Flow["commands"][number]): string {
  if (!c.name) return c.id;
  return c.trigger === "command" ? `/${c.name}` : c.name;
}

function commandSignature(c: Flow["commands"][number]): string {
  return JSON.stringify([c.trigger, c.name, c.description]);
}

/** A block without its nested children, so a child edit does not also mark the parent. */
function blockSignature(b: Block | InitBlock): string {
  const rest = { ...b } as Record<string, unknown>;
  delete rest["blocks"];
  return JSON.stringify(rest);
}

function blockEntries(f: Flow): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (list: (Block | InitBlock)[]) => {
    for (const b of list) {
      out.set(b.id, blockSignature(b));
      const nested = nestedBlocks(b);
      if (nested) walk(nested);
    }
  };
  for (const c of f.commands) walk(c.blocks);
  walk(f.standaloneBlocks ?? []);
  return out;
}

function countChanges(before: Map<string, string>, after: Map<string, string>) {
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [id, sig] of after) {
    const old = before.get(id);
    if (old === undefined) added++;
    else if (old !== sig) changed++;
  }
  for (const id of before.keys()) if (!after.has(id)) removed++;
  return { added, removed, changed };
}

export function diffFlows(before: Flow, after: Flow): FlowChangeSummary {
  const beforeCommands = new Map(before.commands.map((c) => [c.id, c]));
  const afterCommands = new Map(after.commands.map((c) => [c.id, c]));
  const added: FlowCommandRef[] = [];
  const removed: FlowCommandRef[] = [];
  const changed: FlowCommandRef[] = [];

  for (const c of after.commands) {
    const old = beforeCommands.get(c.id);
    if (!old) added.push({ id: c.id, label: commandLabel(c) });
    else if (commandSignature(old) !== commandSignature(c)) {
      changed.push({ id: c.id, label: commandLabel(c) });
    }
  }
  for (const c of before.commands) {
    if (!afterCommands.has(c.id)) removed.push({ id: c.id, label: commandLabel(c) });
  }

  const blocks = countChanges(blockEntries(before), blockEntries(after));
  const init = countChanges(
    new Map(before.init.map((b) => [b.id, blockSignature(b)])),
    new Map(after.init.map((b) => [b.id, blockSignature(b)])),
  );

  const hasChanges =
    added.length > 0 ||
    removed.length > 0 ||
    changed.length > 0 ||
    blocks.added > 0 ||
    blocks.removed > 0 ||
    blocks.changed > 0 ||
    init.added > 0 ||
    init.removed > 0 ||
    init.changed > 0;

  return { commands: { added, removed, changed }, blocks, init, hasChanges };
}
