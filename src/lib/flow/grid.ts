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
  CANVAS_MAX_CELL,
  CANVAS_MIN_CELL,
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
import { measuredHeight } from "./measured";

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
  minCell = 0,
): boolean {
  if (cell.c < minCell || cell.r < minCell) return false;
  if (cell.c > CANVAS_MAX_CELL || cell.r > CANVAS_MAX_CELL) return false;
  const probe = { pos: cell, size };
  for (const it of taken) {
    if (selfId !== undefined && it.id === selfId) continue;
    if (cellsOverlap(probe, it)) return false;
  }
  return true;
}

/** A cell inside a card grid: stays under the pointer, never off the grid's top/left. */
export function clampCell(cell: Cell): Cell {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { c: Math.max(0, round(cell.c)), r: Math.max(0, round(cell.r)) };
}

/**
 * A cell on the plane: keeps the exact drop position inside the finite canvas, which
 * covers negative coordinates as well as positive ones.
 */
export function clampPlaneCell(cell: Cell): Cell {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const clamp = (n: number) => Math.min(CANVAS_MAX_CELL, Math.max(CANVAS_MIN_CELL, round(n)));
  return { c: clamp(cell.c), r: clamp(cell.r) };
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

/**
 * Nearest cell to `want` where `size` fits: the cell itself, else the closest free one.
 * Grids keep cells at zero or above by default; plane items may also go negative.
 */
export function findFreeCell(
  taken: Iterable<PlacedItem>,
  want: Cell,
  size: Footprint,
  selfId?: string,
  opts: { allowNegative?: boolean } = {},
): Cell {
  // Materialized once: the ring search probes the same list over and over.
  const items = [...taken];
  const minCell = opts.allowNegative ? CANVAS_MIN_CELL : 0;
  if (fits(items, selfId, want, size, minCell)) return want;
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
      if (fits(items, selfId, cell, size, minCell)) return cell;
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
  const cell = {
    c: Math.min(CANVAS_MAX_CELL, Math.max(CANVAS_MIN_CELL, want.c)),
    r: Math.min(CANVAS_MAX_CELL, Math.max(CANVAS_MIN_CELL, want.r)),
  };
  if (fits(items, selfId, cell, size, CANVAS_MIN_CELL)) return cell;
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
    .filter((x) => x.c >= CANVAS_MIN_CELL && x.r >= CANVAS_MIN_CELL)
    .filter((x) => x.c <= CANVAS_MAX_CELL && x.r <= CANVAS_MAX_CELL)
    .filter((x) => !coversItem(items, selfId, x, dropW, dropH))
    .sort((a, b) => dist2(a) - dist2(b))[0];
  return nearest ?? findFreeCell(items, cell, size, selfId, { allowNegative: true });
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

/** Bounding box of a plane holding `items`, in cells: origin plus size. */
export function gridBounds(items: Iterable<{ pos: Cell; size: Footprint }>): {
  minC: number;
  minR: number;
  cols: number;
  rows: number;
} {
  let minC = 0;
  let minR = 0;
  let maxC = 1;
  let maxR = 1;
  for (const it of items) {
    const c = Number.isFinite(it.pos.c) ? it.pos.c : 0;
    const r = Number.isFinite(it.pos.r) ? it.pos.r : 0;
    minC = Math.min(minC, Math.floor(c));
    minR = Math.min(minR, Math.floor(r));
    maxC = Math.max(maxC, Math.ceil(c + it.size.cw));
    maxR = Math.max(maxR, Math.ceil(r + it.size.ch));
  }
  return { minC, minR, cols: maxC - minC, rows: maxR - minR };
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
  if (!isContainerBlock(b)) {
    // A rendered leaf card can grow past its base tile when the editor shows more
    // controls (e.g. media); fall back to TILE_H until the card has been measured.
    const measured = measuredHeight(b.id);
    return { w: TILE_W, h: measured !== undefined && measured > TILE_H ? measured : TILE_H };
  }
  const inner = stackedPixelSize(b.blocks, layout);
  return {
    w: CARD_PAD * 2 + inner.w,
    h: ADMIN_IF_HEADER_H + containerSettingsHeight(b) + ADMIN_IF_FOOTER_H + NODE_GAP + inner.h,
  };
}

/** Rendered pixel box of placed items, measured from their real pixel sizes. */
export function placedPixelExtent(items: PlacedItem[]): { w: number; h: number } {
  if (items.length === 0) return gridPixelSize({ cols: 1, rows: 1 });
  let w = 0;
  let h = 0;
  for (const it of items) {
    const px = itemPixelSize(it);
    w = Math.max(w, it.pos.c * CELL_W + px.w);
    h = Math.max(h, it.pos.r * CELL_H + px.h);
  }
  return { w, h };
}

export function blockFootprint(b: Block | InitBlock, layout: Layout): Footprint {
  const s = blockPixelSize(b, layout);
  return toFootprint(s.w, s.h);
}

/** Rendered size of a command card on the plane. */
export function commandPixelSize(cmd: CommandBlock, layout: Layout): { w: number; h: number } {
  const inner = placedPixelExtent(
    placedItems(
      cmd.blocks,
      layout,
      (x) => blockFootprint(x, layout),
      (x) => blockPixelSize(x, layout),
    ),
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
  const inner = placedPixelExtent(
    placedItems(
      init,
      layout,
      () => ({ cw: 1, ch: 1 }),
      (x) => blockPixelSize(x, layout),
    ),
  );
  return {
    w: CARD_PAD * 2 + inner.w,
    h: INIT_HEADER_H + NODE_GAP + inner.h + CARD_FOOTER_H + CARD_PAD * 2,
  };
}

export function initSectionFootprint(init: InitBlock[], layout: Layout): Footprint {
  const s = initSectionPixelSize(init, layout);
  return toFootprint(s.w, s.h);
}

type ReflowBox = { left: number; top: number; right: number; bottom: number };
type ReflowEntry = {
  id: string;
  cell: Cell;
  px: { w: number; h: number };
  box: ReflowBox;
};

function reflowEntry(id: string, cell: Cell, px: { w: number; h: number }): ReflowEntry {
  const copy = { c: cell.c, r: cell.r };
  const left = copy.c * CELL_W;
  const top = copy.r * CELL_H;
  return { id, cell: copy, px, box: { left, top, right: left + px.w, bottom: top + px.h } };
}

function reflowOverlap(a: ReflowBox, b: ReflowBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Moves items that overlap a grown item downward, cascading to whatever they hit. */
function reflowEntries(
  entries: ReflowEntry[],
  blockerId: string,
  onMove: (id: string, cell: Cell) => void,
): boolean {
  const blocker = entries.find((e) => e.id === blockerId)!;
  const seen = new Set([blockerId]);
  const queue: ReflowEntry[] = [blocker];
  let changed = false;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const e of entries) {
      if (seen.has(e.id)) continue;
      if (!reflowOverlap(cur.box, e.box)) continue;
      // Items placed above the grown block stay put; only blocks below are pushed.
      if (e.cell.r < cur.cell.r - 1e-6) continue;
      const newR = Math.ceil(((cur.box.bottom + TILE_GAP) / CELL_H) * 1000) / 1000;
      e.cell = { c: e.cell.c, r: newR };
      const left = e.cell.c * CELL_W;
      const top = e.cell.r * CELL_H;
      e.box = { left, top, right: left + e.px.w, bottom: top + e.px.h };
      onMove(e.id, { ...e.cell });
      seen.add(e.id);
      queue.push(e);
      changed = true;
    }
  }
  return changed;
}

function blockEntries(items: (Block | InitBlock)[], layout: Layout): ReflowEntry[] {
  return items.map((b) =>
    reflowEntry(b.id, layout[b.id] ?? { c: 0, r: 0 }, blockPixelSize(b, layout)),
  );
}

function blockListContains(blocks: Block[], id: string): boolean {
  for (const b of blocks) {
    if (b.id === id) return true;
    if (isContainerBlock(b) && blockListContains(b.blocks, id)) return true;
  }
  return false;
}

function planeEntries(f: Flow): ReflowEntry[] {
  const entries: ReflowEntry[] = [
    reflowEntry(INIT_SECTION_ID, f.initPos, initSectionPixelSize(f.init, f.layout)),
  ];
  for (const c of f.commands) {
    entries.push(
      reflowEntry(c.id, f.layout[c.id] ?? { c: 0, r: 0 }, commandPixelSize(c, f.layout)),
    );
  }
  for (const b of f.standaloneBlocks ?? []) {
    entries.push(reflowEntry(b.id, f.layout[b.id] ?? { c: 0, r: 0 }, blockPixelSize(b, f.layout)));
  }
  return entries;
}

function movePlaneItem(f: Flow, id: string, cell: Cell): void {
  if (id === INIT_SECTION_ID) f.initPos = cell;
  else f.layout[id] = cell;
}

/**
 * Keeps the canvas readable after a block card measured taller than its tile: every
 * block below the grown card slides down just enough to clear it, and so does the
 * parent card on the plane. Returns true when any layout cell changed.
 */
export function reflowMeasuredChange(f: Flow, changedId: string): boolean {
  for (const c of f.commands) {
    // Nested children are auto-stacked, so their top-level container is the blocker.
    const top = c.blocks.find((b) => blockListContains([b], changedId));
    if (!top) continue;
    const innerChanged = reflowEntries(blockEntries(c.blocks, f.layout), top.id, (id, cell) => {
      f.layout[id] = cell;
    });
    const planeChanged = reflowEntries(planeEntries(f), c.id, (id, cell) =>
      movePlaneItem(f, id, cell),
    );
    return innerChanged || planeChanged;
  }
  if (f.init.some((b) => b.id === changedId)) {
    const innerChanged = reflowEntries(blockEntries(f.init, f.layout), changedId, (id, cell) => {
      f.layout[id] = cell;
    });
    const planeChanged = reflowEntries(planeEntries(f), INIT_SECTION_ID, (id, cell) =>
      movePlaneItem(f, id, cell),
    );
    return innerChanged || planeChanged;
  }
  if ((f.standaloneBlocks ?? []).some((b) => b.id === changedId)) {
    return reflowEntries(planeEntries(f), changedId, (id, cell) => movePlaneItem(f, id, cell));
  }
  return false;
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
