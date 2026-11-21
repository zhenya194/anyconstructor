import type { Block, Flow, InitBlock } from "./types";
import { nestedBlocks } from "./grid";
import { findBlockDeep } from "./normalize";
import { uid } from "./factory";

/**
 * Deep-clones a block (or init block) assigning fresh ids to it and to every
 * block nested inside it. Nested children get no layout cell (they are auto-stacked),
 * so cloning is safe for top-level and nested blocks alike.
 */
export function cloneBlockWithIds<T extends Block | InitBlock>(block: T): T {
  const clone = structuredClone(block);
  const assign = (b: Block | InitBlock): void => {
    b.id = uid();
    const nested = nestedBlocks(b);
    if (nested) for (const x of nested) assign(x);
  };
  assign(clone);
  return clone;
}

/** Every block id in the flow (command blocks, their nested children, init blocks). */
export function collectBlockIds(f: Flow): Set<string> {
  const ids = new Set<string>();
  const walk = (b: Block | InitBlock) => {
    ids.add(b.id);
    const nested = nestedBlocks(b);
    if (nested) for (const x of nested) walk(x);
  };
  for (const c of f.commands) for (const b of c.blocks) walk(b);
  for (const b of f.standaloneBlocks ?? []) walk(b);
  for (const b of f.init) ids.add(b.id);
  return ids;
}

/** Where a block lives: the init section, or a command (top-level when `parentId` is null, else inside that container block). */
export type BlockLocation =
  { kind: "init" } | { kind: "cmd"; cid: string; parentId: string | null } | { kind: "standalone" };

/** Finds the list that directly holds `id`, or null when the block is gone. */
export function findBlockLocation(f: Flow, id: string): BlockLocation | null {
  if (f.init.some((b) => b.id === id)) return { kind: "init" };
  if ((f.standaloneBlocks ?? []).some((b) => b.id === id)) return { kind: "standalone" };
  const findIn = (list: Block[], parentId: string | null, cid: string): BlockLocation | null => {
    for (const b of list) {
      if (b.id === id) return { kind: "cmd", cid, parentId };
      const nested = nestedBlocks(b);
      if (nested) {
        const found = findIn(nested, b.id, cid);
        if (found) return found;
      }
    }
    return null;
  };
  for (const c of f.commands) {
    const found = findIn(c.blocks, null, c.id);
    if (found) return found;
  }
  return null;
}

/** Re-exported so callers can type their clipboard items. */
export type ClipboardItem = { kind: "init"; block: InitBlock } | { kind: "block"; block: Block };

/** Collects the ids of `blocks` and everything nested in them. */
export function collectBlocksDeep(blocks: (Block | InitBlock)[], out: string[] = []): string[] {
  for (const b of blocks) {
    out.push(b.id);
    const nested = nestedBlocks(b);
    if (nested) collectBlocksDeep(nested, out);
  }
  return out;
}

/** Builds a clipboard snapshot of the given block ids (deep copies, original ids kept). */
export function snapshotBlocks(f: Flow, ids: Iterable<string>): ClipboardItem[] {
  const out: ClipboardItem[] = [];
  for (const id of ids) {
    const init = f.init.find((b) => b.id === id);
    if (init) {
      out.push({ kind: "init", block: structuredClone(init) });
      continue;
    }
    const standalone = (f.standaloneBlocks ?? []).find((b) => b.id === id);
    if (standalone) {
      out.push({ kind: "block", block: structuredClone(standalone) });
      continue;
    }
    for (const c of f.commands) {
      const b = findBlockDeep(c.blocks, id);
      if (b) {
        out.push({ kind: "block", block: structuredClone(b) });
        break;
      }
    }
  }
  return out;
}
