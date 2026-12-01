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
 * True when `size` at `cell` hits nothing in `taken` (ignoring `selfId`).
 * Rectangle math keeps the check correct for cells that carry sub-cell precision
 * (blocks stay exactly where the pointer released them).
 */
function fits(
  taken: Iterable<PlacedItem>,
  selfId: string | undefined,
  cell: Cell,
  size: Footprint,
): boolean {
  if (cell.c < 0 || cell.r < 0) return false;
  const probe = { pos: cell, size };
  for (const it of taken) {
    if (selfId !== undefined && it.id === selfId) continue;
    if (cellsOverlap(probe, it)) return false;
  }
  return true;
}

/** A cell kept inside the canvas: dropped items stay under the pointer, never off the top/left. */
export function clampCell(cell: Cell): Cell {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { c: Math.max(0, round(cell.c)), r: Math.max(0, round(cell.r)) };
}

/**
 * Cell for an item added by a click (it has no release point): right after the last item
 * in reading order, so the new block continues the sequence instead of filling a hole in
 * the middle of the grid. The nearest free cell is used when that spot is taken.
 */
export function appendCell(taken: Iterable<PlacedItem>, size: Footprint): Cell {
  const items = [...taken];
  if (items.length === 0) return { c: 0, r: 0 };
  let last = items[0]!;
  for (const it of items) {
    if (it.pos.r > last.pos.r || (it.pos.r === last.pos.r && it.pos.c > last.pos.c)) last = it;
  }
  return findFreeCell(items, { c: last.pos.c + last.size.cw, r: last.pos.r }, size);
}

/** Rendered pixel size of a placed item: its real size when known, else its cell rect. */
function itemPixelSize(it: PlacedItem): { w: number; h: number } {
  return it.px ?? { w: it.size.cw * CELL_W - TILE_GAP, h: it.size.ch * CELL_H - TILE_GAP };
}

/** True when `size` at `cell` covers no taken cell (ignoring `selfId`). */
export function isFreeCell(
  taken: Iterable<PlacedItem>,
  cell: Cell,
  size: Footprint,
  selfId?: string,
): boolean {
  return fits(taken, selfId, cell, size);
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
  // Materialized once: the ring search probes the same list over and over.
  const items = [...taken];
  if (fits(items, selfId, want, size)) return want;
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
      if (fits(items, selfId, cell, size)) return cell;
    }
  }
  // No free cell within reach: drop onto a fresh row below everything placed so far.
  return { c: 0, r: maxUsedRow(items) + 1 };
}

/**
 * Share of an item's footprint a drop must cover on both axes before it counts as
 * landing on top of it. Tiles are narrower than the lattice pitch, so a dropped tile
 * can graze a neighbour's cell rectangle by those few pixels — that is not a reason to
 * move it away from where the pointer released it.
 */
const DROP_OVERLAP_SHARE = 0.5;

/** True when the box of `drop` at `at` really covers another item's rendered box. */
function coversItem(
  items: PlacedItem[],
  selfId: string | undefined,
  at: Cell,
  dropW: number,
  dropH: number,
): boolean {
  const dropLeft = at.c * CELL_W;
  const dropTop = at.r * CELL_H;
  return items.some((it) => {
    if (selfId !== undefined && it.id === selfId) return false;
    const s = itemPixelSize(it);
    const left = it.pos.c * CELL_W;
    const top = it.pos.r * CELL_H;
    const overlapC = Math.min(dropLeft + dropW, left + s.w) - Math.max(dropLeft, left);
    const overlapR = Math.min(dropTop + dropH, top + s.h) - Math.max(dropTop, top);
    return (
      overlapC >= Math.min(dropW, s.w) * DROP_OVERLAP_SHARE &&
      overlapR >= Math.min(dropH, s.h) * DROP_OVERLAP_SHARE
    );
  });
}

/**
 * Cell for a card the user dropped: the exact release cell unless it really covers
 * another card, in which case it slides out only as far as needed to clear it.
 *
 * Coverage is measured on the items' rendered rectangles, not on their cell
 * footprints: a card's footprint rounds up to whole cells, so a drop into the empty
 * pixels beside a wide card used to look like a full collision and was pushed a whole
 * card away. When the drop does cover something, the closest of the four edge
 * alignments (just left/right/above/below the item) is used instead of the nearest
 * free lattice cell, which can be a whole card away.
 */
export function findDropCell(
  taken: Iterable<PlacedItem>,
  want: Cell,
  size: Footprint,
  selfId?: string,
  px?: { w: number; h: number },
): Cell {
  const items = [...taken];
  const cell = { c: Math.max(0, want.c), r: Math.max(0, want.r) };
  if (fits(items, selfId, cell, size)) return cell;
  const dropW = px?.w ?? size.cw * CELL_W - TILE_GAP;
  const dropH = px?.h ?? size.ch * CELL_H - TILE_GAP;
  if (!coversItem(items, selfId, cell, dropW, dropH)) return cell;

  // Keep the drop in its row/column when possible: slide it just clear of the item it
  // covers instead of relocating it to the nearest free lattice cell.
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const candidates: Cell[] = [];
  for (const it of items) {
    if (selfId !== undefined && it.id === selfId) continue;
    const s = itemPixelSize(it);
    candidates.push({ c: round(it.pos.c - dropW / CELL_W), r: cell.r });
    candidates.push({ c: round(it.pos.c + s.w / CELL_W), r: cell.r });
    candidates.push({ c: cell.c, r: round(it.pos.r - dropH / CELL_H) });
    candidates.push({ c: cell.c, r: round(it.pos.r + s.h / CELL_H) });
  }
  const dist2 = (x: Cell) => ((x.c - want.c) * CELL_W) ** 2 + ((x.r - want.r) * CELL_H) ** 2;
  const nearest = candidates
    .filter((x) => x.c >= 0 && x.r >= 0)
    .filter((x) => !coversItem(items, selfId, x, dropW, dropH))
    .sort((a, b) => dist2(a) - dist2(b))[0];
  return nearest ?? findFreeCell(items, cell, size, selfId);
}

/** First free cell in reading order — auto-layout for items without a saved cell. */
export function firstFreeCell(taken: Iterable<PlacedItem>, size: Footprint): Cell {
  const items = [...taken];
  for (let r = 0; r < 256; r++) {
    for (let c = 0; c < 256; c++) {
      const cell = { c, r };
      if (fits(items, undefined, cell, size)) return cell;
    }
  }
  // Never return an occupied cell: fall back to a fresh row below everything placed.
  return { c: 0, r: maxUsedRow(items) + 1 };
}

/** Item list in placed form, ready for occupancy math. */
export function placedItems<T extends { id: string }>(
  items: T[],
  layout: Layout,
  sizeOf: (x: T) => Footprint,
  pxOf?: (x: T) => { w: number; h: number },
): PlacedItem[] {
  return items.map((x) => {
    const pos = layout[x.id] ?? { c: 0, r: 0 };
    const size = sizeOf(x);
    return pxOf ? { id: x.id, pos, size, px: pxOf(x) } : { id: x.id, pos, size };
  });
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
