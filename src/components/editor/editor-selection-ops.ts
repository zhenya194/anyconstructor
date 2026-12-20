import {
  blockFootprint,
  cloneBlockWithIds,
  collectBlocksDeep,
  extractBlockDeep,
  findBlockDeep,
  findBlockLocation,
  findFreeCell,
  nestedBlocks,
  type ClipboardItem,
  type Flow,
} from "@/lib/flow";
import { blockItems, centerCell, initItems, planeItems } from "./editor-geometry";

/** Inserts `items` into the holder of `anchorId` (or the last command). Returns the new ids. */
export function insertClipboardItems(
  f: Flow,
  items: ClipboardItem[],
  anchorId: string | null,
): string[] {
  const newIds: string[] = [];
  const anchorLoc = anchorId ? findBlockLocation(f, anchorId) : null;
  const anchorCell = anchorId ? f.layout[anchorId] : undefined;
  const lastCmdId = f.commands[f.commands.length - 1]?.id ?? null;

  for (const item of items) {
    if (item.kind === "init") {
      const clone = cloneBlockWithIds(item.block);
      const taken = initItems(f);
      const want = anchorLoc?.kind === "init" && anchorCell ? anchorCell : centerCell(taken);
      f.layout[clone.id] = findFreeCell(taken, want, { cw: 1, ch: 1 }, clone.id);
      f.init.push(clone);
      newIds.push(clone.id);
      continue;
    }
    const cid = anchorLoc?.kind === "cmd" ? anchorLoc.cid : lastCmdId;
    if (!cid) continue;
    const cmd = f.commands.find((x) => x.id === cid);
    if (!cmd) continue;
    const clone = cloneBlockWithIds(item.block);
    const parentId = anchorLoc?.kind === "cmd" ? anchorLoc.parentId : null;
    if (parentId) {
      // Paste into the same container list the anchor lives in.
      const parent = findBlockDeep(cmd.blocks, parentId);
      const list = parent ? nestedBlocks(parent) : null;
      if (!list) continue;
      list.push(clone);
      newIds.push(clone.id);
      continue;
    }
    const { taken } = blockItems(f, cid, null);
    f.layout[clone.id] = findFreeCell(
      taken,
      anchorCell ?? centerCell(taken),
      blockFootprint(clone, f.layout),
      clone.id,
    );
    cmd.blocks.push(clone);
    newIds.push(clone.id);
  }
  return newIds;
}

/** Clones each block (init, standalone or command block) into the list it already lives in. */
export function duplicateFlowBlocks(f: Flow, ids: Iterable<string>): string[] {
  const newIds: string[] = [];
  for (const id of ids) {
    const loc = findBlockLocation(f, id);
    if (!loc) continue;
    if (loc.kind === "init") {
      const src = f.init.find((b) => b.id === id);
      if (!src) continue;
      const clone = cloneBlockWithIds(src);
      const taken = initItems(f);
      f.layout[clone.id] = findFreeCell(
        taken,
        f.layout[id] ?? centerCell(taken),
        { cw: 1, ch: 1 },
        clone.id,
      );
      f.init.push(clone);
      newIds.push(clone.id);
      continue;
    }
    if (loc.kind === "standalone") {
      const src = (f.standaloneBlocks ?? []).find((b) => b.id === id);
      if (!src) continue;
      const clone = cloneBlockWithIds(src);
      const taken = planeItems(f);
      f.layout[clone.id] = findFreeCell(
        taken,
        f.layout[id] ?? centerCell(taken),
        blockFootprint(clone, f.layout),
        clone.id,
        { allowNegative: true },
      );
      f.standaloneBlocks!.push(clone);
      newIds.push(clone.id);
      continue;
    }
    const cmd = f.commands.find((x) => x.id === loc.cid);
    if (!cmd) continue;
    if (loc.parentId) {
      const parent = findBlockDeep(cmd.blocks, loc.parentId);
      const list = parent ? nestedBlocks(parent) : null;
      const src = findBlockDeep(cmd.blocks, id);
      if (!list || !src) continue;
      const clone = cloneBlockWithIds(src);
      // Nested children are auto-stacked: insert right after the source.
      list.splice(list.indexOf(src) + 1, 0, clone);
      newIds.push(clone.id);
      continue;
    }
    const src = cmd.blocks.find((x) => x.id === id);
    if (!src) continue;
    const clone = cloneBlockWithIds(src);
    const { taken } = blockItems(f, loc.cid, null);
    f.layout[clone.id] = findFreeCell(
      taken,
      f.layout[id] ?? centerCell(taken),
      blockFootprint(clone, f.layout),
      clone.id,
    );
    cmd.blocks.push(clone);
    newIds.push(clone.id);
  }
  return newIds;
}

/** Removes the given blocks wherever they live, with their layout cell and connections. */
export function deleteFlowBlocks(f: Flow, ids: Iterable<string>): void {
  for (const id of ids) {
    if (f.standaloneBlocks) {
      const sIdx = f.standaloneBlocks.findIndex((b) => b.id === id);
      if (sIdx >= 0) {
        f.standaloneBlocks.splice(sIdx, 1);
        delete f.layout[id];
        f.connections = (f.connections ?? []).filter((c) => c.fromId !== id && c.toId !== id);
        continue;
      }
    }
    const i = f.init.findIndex((b) => b.id === id);
    if (i >= 0) {
      f.init.splice(i, 1);
      delete f.layout[id];
      f.connections = (f.connections ?? []).filter((c) => c.fromId !== id && c.toId !== id);
      continue;
    }
    for (const c of f.commands) {
      if (extractBlockDeep(c.blocks, id)) {
        delete f.layout[id];
        f.connections = (f.connections ?? []).filter(
          (conn) => conn.fromId !== id && conn.toId !== id,
        );
        break;
      }
    }
  }
}

/** Ids of every block in the context of the selection anchor. */
export function selectAllBlockIds(f: Flow, anchorId: string | null): string[] {
  let ids: string[] = [];
  const loc = anchorId ? findBlockLocation(f, anchorId) : null;
  if (loc?.kind === "init") {
    ids = f.init.map((b) => b.id);
  } else if (loc?.kind === "cmd") {
    const cmd = f.commands.find((x) => x.id === loc.cid);
    if (cmd) {
      if (loc.parentId) {
        const parent = findBlockDeep(cmd.blocks, loc.parentId);
        const list = parent ? nestedBlocks(parent) : null;
        if (list) ids = collectBlocksDeep(list);
      } else {
        ids = collectBlocksDeep(cmd.blocks);
      }
    }
  } else {
    const last = f.commands[f.commands.length - 1];
    ids = last ? collectBlocksDeep(last.blocks) : f.init.map((b) => b.id);
  }
  return ids;
}
