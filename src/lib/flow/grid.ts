import type {
  Block,
  Cell,
  CommandBlock,
  ContainerBlock,
  Footprint,
  Flow,
  InitBlock,
  Layout,
  PlacedItem,
} from "./types";
import {
  ADMIN_IF_FOOTER_H,
  ADMIN_IF_HEADER_H,
  ADMIN_IF_SETTINGS_H,
  CARD_FOOTER_H,
  CARD_HEADER_H,
  CARD_PAD,
  CELL_H,
  CELL_W,
  FSM_IF_SETTINGS_H,
  FSM_LISTEN_SETTINGS_H,
  INIT_HEADER_H,
  NODE_GAP,
  TILE_GAP,
  TILE_H,
  TILE_W,
} from "./constants";

/** Pseudo-id of the «Инициализация» card when it acts as a plane obstacle. */
export const INIT_SECTION_ID = "__init__";

const cellKey = (c: number, r: number) => `${c},${r}`;

/** Cells covered by `taken`, ignoring `selfId`. */
function busyCells(taken: Iterable<PlacedItem>, selfId?: string): Set<string> {
  const busy = new Set<string>();
  for (const it of taken) {
    if (selfId !== undefined && it.id === selfId) continue;
    for (let dc = 0; dc < it.size.cw; dc++) {
      for (let dr = 0; dr < it.size.ch; dr++) busy.add(cellKey(it.pos.c + dc, it.pos.r + dr));
    }
  }
  return busy;
}

function fits(busy: Set<string>, cell: Cell, size: Footprint): boolean {
  if (cell.c < 0 || cell.r < 0) return false;
  for (let dc = 0; dc < size.cw; dc++) {
    for (let dr = 0; dr < size.ch; dr++) {
      if (busy.has(cellKey(cell.c + dc, cell.r + dr))) return false;
    }
  }
  return true;
}

/** True when `size` at `cell` covers no taken cell (ignoring `selfId`). */
export function isFreeCell(
  taken: Iterable<PlacedItem>,
  cell: Cell,
  size: Footprint,
  selfId?: string,
): boolean {
  return fits(busyCells(taken, selfId), cell, size);
}

/** Bottom row covered by any placed item, for the "fresh row" fallback. */
function maxUsedRow(taken: Iterable<PlacedItem>): number {
  let maxRow = -1;
  for (const it of taken) maxRow = Math.max(maxRow, it.pos.r + it.size.ch - 1);
  return maxRow;
}

/** Nearest cell to `want` where `size` fits: the cell itself, else the closest free one. */
export function findFreeCell(
  taken: Iterable<PlacedItem>,
  want: Cell,
  size: Footprint,
  selfId?: string,
): Cell {
  const busy = busyCells(taken, selfId);
  if (fits(busy, want, size)) return want;
  const dist2 = (x: Cell) => (x.c - want.c) ** 2 + (x.r - want.r) ** 2;
  for (let d = 1; d < 4096; d++) {
    const ring: Cell[] = [];
    for (let dc = -d; dc <= d; dc++) {
      ring.push({ c: want.c + dc, r: want.r - d });
      ring.push({ c: want.c + dc, r: want.r + d });
    }
    for (let dr = -d + 1; dr <= d - 1; dr++) {
      ring.push({ c: want.c - d, r: want.r + dr });
      ring.push({ c: want.c + d, r: want.r + dr });
    }
    ring.sort((a, b) => dist2(a) - dist2(b));
    for (const cell of ring) {
      if (fits(busy, cell, size)) return cell;
    }
  }
  // No free cell within reach: drop onto a fresh row below everything placed so far.
  return { c: 0, r: maxUsedRow(taken) + 1 };
}

/** True when two placed rectangles share at least one cell. */
function cellsOverlap(
  a: { pos: Cell; size: Footprint },
  b: { pos: Cell; size: Footprint },
): boolean {
  return (
    a.pos.c < b.pos.c + b.size.cw &&
    b.pos.c < a.pos.c + a.size.cw &&
    a.pos.r < b.pos.r + b.size.ch &&
    b.pos.r < a.pos.r + a.size.ch
  );
}

/**
 * Exact placement with displacement. `selfId` keeps the cell the user dropped it on,
 * and every item it lands on is pushed along the drag direction (`from` → `want`),
 * cascading into anything further along the way. Unlike `findFreeCell`, the dropped
 * item never snaps to another cell.
 *
 * Returns the new cells of the displaced items (including the init card, whose id is
 * `INIT_SECTION_ID`); the caller writes them back into the layout.
 */
export function pushOverlapping(
  taken: Iterable<PlacedItem>,
  selfId: string,
  want: Cell,
  size: Footprint,
  from: Cell,
): { id: string; pos: Cell }[] {
  const dc = want.c - from.c;
  const dr = want.r - from.r;
  const horizontal = Math.abs(dc) >= Math.abs(dr);
  const dir = Math.sign(horizontal ? dc : dr);
  if (dir === 0) return [];

  const pending = [...taken]
    .filter((it) => it.id !== selfId)
    .map((it) => ({ id: it.id, pos: { ...it.pos }, size: it.size }));
  const placed: { id: string; pos: Cell; size: Footprint }[] = [{ id: selfId, pos: want, size }];
  const displaced: { id: string; pos: Cell }[] = [];

  for (let guard = 0; guard < 512; guard++) {
    // Take the closest blocked item first so blocks cascade instead of piling up.
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < pending.length; i++) {
      const it = pending[i]!;
      if (!placed.some((p) => cellsOverlap(it, p))) continue;
      const dist = (it.pos.c - want.c) ** 2 + (it.pos.r - want.r) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;

    const it = pending.splice(bestIdx, 1)[0]!;
    for (let inner = 0; inner < 512; inner++) {
      const hit = placed.find((p) => cellsOverlap(it, p));
      if (!hit) break;
      const next: Cell = horizontal
        ? { c: dir > 0 ? hit.pos.c + hit.size.cw : hit.pos.c - it.size.cw, r: it.pos.r }
        : { c: it.pos.c, r: dir > 0 ? hit.pos.r + hit.size.ch : hit.pos.r - it.size.ch };
      if (next.c < 0 || next.r < 0) {
        // No room in the drag direction (canvas edge): settle for the nearest free cell.
        it.pos = findFreeCell([...placed, ...pending], it.pos, it.size, it.id);
        break;
      }
      it.pos = next;
    }
    placed.push(it);
    displaced.push({ id: it.id, pos: { ...it.pos } });
  }
  return displaced;
}

/** First free cell in reading order — auto-layout for items without a saved cell. */
export function firstFreeCell(taken: Iterable<PlacedItem>, size: Footprint): Cell {
  const busy = busyCells(taken);
  for (let r = 0; r < 256; r++) {
    for (let c = 0; c < 256; c++) {
      const cell = { c, r };
      if (fits(busy, cell, size)) return cell;
    }
  }
  // Never return an occupied cell: fall back to a fresh row below everything placed.
  return { c: 0, r: maxUsedRow(taken) + 1 };
}

/** Item list in placed form, ready for occupancy math. */
export function placedItems<T extends { id: string }>(
  items: T[],
  layout: Layout,
  sizeOf: (x: T) => Footprint,
): PlacedItem[] {
  return items.map((x) => ({ id: x.id, pos: layout[x.id] ?? { c: 0, r: 0 }, size: sizeOf(x) }));
}

/** Bounding size of a grid holding `items`, in cells (at least 1×1). */
export function gridExtent(items: Iterable<{ pos: Cell; size: Footprint }>): {
  cols: number;
  rows: number;
} {
  let cols = 1;
  let rows = 1;
  for (const it of items) {
    cols = Math.max(cols, it.pos.c + it.size.cw);
    rows = Math.max(rows, it.pos.r + it.size.ch);
  }
  return { cols, rows };
}

/**
 * Pixel layout of an auto-stacked column of child blocks (container blocks'
 * children are not draggable and are laid out top to bottom in array order).
 */
export function stackedBlocks(
  items: (Block | InitBlock)[],
  layout: Layout,
): { id: string; top: number; w: number; h: number }[] {
  const placed: { id: string; top: number; w: number; h: number }[] = [];
  let top = 0;
  for (const x of items) {
    const s = blockPixelSize(x, layout);
    placed.push({ id: x.id, top, w: s.w, h: s.h });
    top += s.h + TILE_GAP;
  }
  return placed;
}

/** Bounding size of an auto-stacked column of child blocks (at least one tile). */
export function stackedPixelSize(
  items: (Block | InitBlock)[],
  layout: Layout,
): { w: number; h: number } {
  const placed = stackedBlocks(items, layout);
  let w = TILE_W;
  for (const p of placed) w = Math.max(w, p.w);
  const last = placed[placed.length - 1];
  const h = last ? last.top + last.h : TILE_H;
  return { w, h };
}

/** Pixel size of a grid's content area (tiles plus the gaps between them). */
export function gridPixelSize(extent: { cols: number; rows: number }): { w: number; h: number } {
  return { w: extent.cols * CELL_W - TILE_GAP, h: extent.rows * CELL_H - TILE_GAP };
}

function toFootprint(w: number, h: number): Footprint {
  return { cw: Math.max(1, Math.ceil(w / CELL_W)), ch: Math.max(1, Math.ceil(h / CELL_H)) };
}

/** True when a block holds a nested block list of its own. */
export function isContainerBlock(b: Block | InitBlock): b is ContainerBlock {
  return b.type === "admin_if" || b.type === "fsm_if" || b.type === "fsm_listen";
}

/** The nested block list of a container block; null for leaf blocks. */
export function nestedBlocks(b: Block | InitBlock): Block[] | null {
  return isContainerBlock(b) ? b.blocks : null;
}

/** Height of a container's settings rows inside its node card. */
export function containerSettingsHeight(b: ContainerBlock): number {
  switch (b.type) {
    case "admin_if":
      return ADMIN_IF_SETTINGS_H;
    case "fsm_if":
      return FSM_IF_SETTINGS_H;
    case "fsm_listen":
      return FSM_LISTEN_SETTINGS_H;
  }
}

/**
 * Rendered size of a block tile: a leaf is one cell; a container is its node card
 * (header + settings + «add block» footer) plus the connector gap and the
 * auto-stacked column of child nodes below it.
 */
export function blockPixelSize(b: Block | InitBlock, layout: Layout): { w: number; h: number } {
  if (!isContainerBlock(b)) return { w: TILE_W, h: TILE_H };
  const inner = stackedPixelSize(b.blocks, layout);
  return {
    w: CARD_PAD * 2 + inner.w,
    h: ADMIN_IF_HEADER_H + containerSettingsHeight(b) + ADMIN_IF_FOOTER_H + NODE_GAP + inner.h,
  };
}

export function blockFootprint(b: Block | InitBlock, layout: Layout): Footprint {
  const s = blockPixelSize(b, layout);
  return toFootprint(s.w, s.h);
}

/** Rendered size of a command card on the plane. */
export function commandPixelSize(cmd: CommandBlock, layout: Layout): { w: number; h: number } {
  const inner = gridPixelSize(
    gridExtent(placedItems(cmd.blocks, layout, (x) => blockFootprint(x, layout))),
  );
  return {
    w: CARD_PAD * 2 + inner.w,
    h: CARD_HEADER_H + NODE_GAP + inner.h + CARD_FOOTER_H + CARD_PAD * 2,
  };
}

export function commandFootprint(cmd: CommandBlock, layout: Layout): Footprint {
  const s = commandPixelSize(cmd, layout);
  return toFootprint(s.w, s.h);
}

/** Rendered size of the «Инициализация» card on the plane. */
export function initSectionPixelSize(init: InitBlock[], layout: Layout): { w: number; h: number } {
  const inner = gridPixelSize(gridExtent(placedItems(init, layout, () => ({ cw: 1, ch: 1 }))));
  return {
    w: CARD_PAD * 2 + inner.w,
    h: INIT_HEADER_H + NODE_GAP + inner.h + CARD_FOOTER_H + CARD_PAD * 2,
  };
}

export function initSectionFootprint(init: InitBlock[], layout: Layout): Footprint {
  const s = initSectionPixelSize(init, layout);
  return toFootprint(s.w, s.h);
}

/** Keeps item arrays in execution order: reading order of their grid cells. */
export function syncFlowOrder(f: Flow): void {
  const cmp = (a: { id: string }, b: { id: string }) => {
    const pa = f.layout[a.id] ?? { c: 0, r: 0 };
    const pb = f.layout[b.id] ?? { c: 0, r: 0 };
    return pa.r - pb.r || pa.c - pb.c;
  };
  const sortBlocks = (blocks: Block[]) => {
    blocks.sort(cmp);
    for (const b of blocks) {
      const nested = nestedBlocks(b);
      if (nested) sortBlocks(nested);
    }
  };
  f.commands.sort(cmp);
  f.init.sort(cmp);
  for (const c of f.commands) sortBlocks(c.blocks);
}
