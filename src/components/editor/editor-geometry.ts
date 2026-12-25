import {
  appendCell,
  blockFootprint,
  blockPixelSize,
  CELL_H,
  CELL_W,
  clampCell,
  commandFootprint,
  commandPixelSize,
  findBlockDeep,
  gridExtent,
  initSectionFootprint,
  initSectionPixelSize,
  nestedBlocks,
  placedItems,
  type Block,
  type Cell,
  type Flow,
  type Footprint,
  type InitBlock,
  type PlacedItem,
} from "@/lib/flow";
import { sameDropTarget, type DropTarget } from "./constants";

/**
 * Cell for a block that is being placed. A drop keeps the exact release cell (sub-cell
 * precision, free placement — it may overlap a neighbour, but it never jumps away from
 * the pointer), while a block added by a click has no release point and is appended
 * after the last block in reading order.
 */
export function placementCell(taken: PlacedItem[], drop: Cell | undefined, size: Footprint): Cell {
  return drop ? clampCell(drop) : appendCell(taken, size);
}

/** Lattice origin of a plane element (0 for card grids). */
function cellOrigin(el: HTMLElement): Cell {
  const c = Number(el.dataset["originC"]);
  const r = Number(el.dataset["originR"]);
  return { c: Number.isFinite(c) ? c : 0, r: Number.isFinite(r) ? r : 0 };
}

/** Cell under a screen point for the given grid element. */
export function cellAt(
  el: HTMLElement | null,
  clientX: number,
  clientY: number,
  scale: number,
): Cell {
  if (!el) return { c: 0, r: 0 };
  const rect = el.getBoundingClientRect();
  const origin = cellOrigin(el);
  const c = Math.round((clientX - rect.left) / scale / CELL_W - 0.5) + origin.c;
  const r = Math.round((clientY - rect.top) / scale / CELL_H - 0.5) + origin.r;
  // A card grid starts at its own top-left; the plane extends into negative cells too.
  if (el.dataset["dropKind"] === "plane") return { c, r };
  return { c: Math.max(0, c), r: Math.max(0, r) };
}

/**
 * Top-left cell of an item dropped at a screen point, keeping the sub-cell offset so
 * the item lands under the pointer instead of snapping to the cell's corner. `grab` is
 * the pointer offset inside the dragged item (0 for a new palette item) and `latticeTop`
 * is the connector gap a block grid reserves above its tiles.
 */
export function dropCellAt(
  el: HTMLElement | null,
  clientX: number,
  clientY: number,
  scale: number,
  opts: { grabX?: number; grabY?: number; latticeTop?: number } = {},
): Cell | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const origin = cellOrigin(el);
  const thousandth = (n: number) => Math.round(n * 1000) / 1000;
  // Client coordinates are screen px, the lattice offset is layout px: scale it too.
  const latticeTop = (opts.latticeTop ?? 0) / CELL_H;
  return {
    c: thousandth((clientX - (opts.grabX ?? 0) - rect.left) / scale / CELL_W) + origin.c,
    r:
      thousandth((clientY - (opts.grabY ?? 0) - rect.top) / scale / CELL_H - latticeTop) + origin.r,
  };
}

/** Connector gap a grid leaves above its tiles (0 for the plane and for empty grids). */
export function latticeTopOf(el: HTMLElement | null): number {
  const top = Number(el?.dataset["latticeTop"]);
  return Number.isFinite(top) ? top : 0;
}

/** Cell at the middle of a grid — where click-added blocks land (not in a row). */
export function centerCell(taken: PlacedItem[]): Cell {
  const { cols, rows } = gridExtent(taken);
  return { c: Math.floor((cols - 1) / 2), r: Math.floor((rows - 1) / 2) };
}

/**
 * Innermost card grid under the pointer, resolved from the elements' DOM rects rather
 * than from `elementFromPoint`. The dragged card follows the cursor as a ghost, and
 * element hit-testing there is unreliable, so geometry keeps the drop target stable no
 * matter how fast or far the pointer moves.
 *
 * A release is rarely pixel-perfect: with the canvas zoomed out a card is only a few
 * dozen screen pixels wide and the pointer often lets go a little beside it. `snapPx`
 * therefore accepts the nearest grid within that screen distance, so a drop just off a
 * card still lands in that card instead of being thrown onto the plane. Only the card
 * the dragged item came from is a snap candidate (`snapTarget`): a release on the empty
 * plane must stay under the pointer instead of being pulled into a neighbour. `accept`
 * drops targets the dragged payload may not enter (an init block cannot go into a
 * command).
 */
export function dropZoneAt(
  plane: HTMLElement | null,
  clientX: number,
  clientY: number,
  opts: {
    draggedEl?: HTMLElement | null;
    snapPx?: number;
    /** The only target a release beside the grid may snap into (the item's own card). */
    snapTarget?: DropTarget | null;
    accept?: (target: DropTarget) => boolean;
  } = {},
): { target: DropTarget; gridEl: HTMLElement | null } | null {
  if (!plane) return null;
  const snapPx = opts.snapPx ?? 0;
  let best: HTMLElement | null = null;
  let bestArea = Infinity;
  let nearest: HTMLElement | null = null;
  let nearestDist = Infinity;
  for (const el of Array.from(plane.querySelectorAll<HTMLElement>("[data-drop-kind]"))) {
    // A dragged container carries its own children grid: that grid moves with the
    // pointer, so it must never become the drop target of its own drag.
    if (opts.draggedEl?.contains(el)) continue;
    const kind = el.dataset["dropKind"];
    // Grids decide the drop; the plane itself always accepts the pointer as a fallback.
    if (kind !== "cmd" && kind !== "init") continue;
    const target: DropTarget | null =
      kind === "init"
        ? { kind: "init" }
        : el.dataset["cid"]
          ? { kind: "cmd", cid: el.dataset["cid"]!, parentId: el.dataset["parent"] || null }
          : null;
    if (!target) continue;
    if (opts.accept && !opts.accept(target)) continue;
    const r = el.getBoundingClientRect();
    const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
    const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
    if (dx === 0 && dy === 0) {
      const area = r.width * r.height;
      if (area < bestArea) {
        bestArea = area;
        best = el;
      }
      continue;
    }
    if (snapPx <= 0) continue;
    // A near-miss may only keep the item in the card it came from: snapping it into
    // any other card would drop it somewhere the user never released it.
    if (!opts.snapTarget || !sameDropTarget(target, opts.snapTarget)) continue;
    const dist = Math.hypot(dx, dy);
    if (dist <= snapPx && dist < nearestDist) {
      nearestDist = dist;
      nearest = el;
    }
  }
  const chosen = best ?? nearest;
  if (!chosen) return null;
  const gridEl = chosen.hasAttribute("data-grid")
    ? chosen
    : chosen.querySelector<HTMLElement>("[data-grid]");
  const kind = chosen.dataset["dropKind"];
  if (kind === "init") return { target: { kind: "init" }, gridEl };
  const cid = chosen.dataset["cid"];
  if (!cid) return null;
  return {
    target: { kind: "cmd", cid, parentId: chosen.dataset["parent"] || null },
    gridEl,
  };
}

/** The plane's placed items: the init section, standalone blocks plus every command card. */
export function planeItems(f: Flow): PlacedItem[] {
  return [
    {
      id: "__init__",
      pos: f.initPos,
      size: initSectionFootprint(f.init, f.layout),
      px: initSectionPixelSize(f.init, f.layout),
    },
    ...placedItems(
      f.commands,
      f.layout,
      (c) => commandFootprint(c, f.layout),
      (c) => commandPixelSize(c, f.layout),
    ),
    ...placedItems(
      f.standaloneBlocks ?? [],
      f.layout,
      (b) => blockFootprint(b, f.layout),
      (b) => blockPixelSize(b, f.layout),
    ),
  ];
}

/** The block list of a command (or of a nested «Если админ») in placed form; null when the target is gone. */
export function blockItems(
  f: Flow,
  cid: string,
  parentId: string | null,
): { list: Block[] | null; taken: PlacedItem[] } {
  const cmd = f.commands.find((x) => x.id === cid);
  if (!cmd) return { list: null, taken: [] };
  let list: Block[] | null = cmd.blocks;
  if (parentId) {
    const p = findBlockDeep(cmd.blocks, parentId);
    list = p ? nestedBlocks(p) : null;
    // Children of container blocks are auto-stacked; they occupy no cells.
    return { list, taken: [] };
  }
  return {
    list,
    taken: placedItems(
      list ?? [],
      f.layout,
      (x) => blockFootprint(x, f.layout),
      (x) => blockPixelSize(x, f.layout),
    ),
  };
}

export function initItems(f: Flow): PlacedItem[] {
  return placedItems(
    f.init,
    f.layout,
    (x) => blockFootprint(x, f.layout),
    (x) => blockPixelSize(x, f.layout),
  );
}

export type FocusPoint = { x: number; y: number };
export type CanvasView = { x: number; y: number; scale: number };

/** Number of blocks in a list, including blocks nested inside container blocks. */
function countBlocks(list: (Block | InitBlock)[]): number {
  let n = 0;
  for (const b of list) {
    n += 1;
    const inner = nestedBlocks(b);
    if (inner) n += countBlocks(inner);
  }
  return n;
}

/** Plane pixel centre of an item at `pos` with rendered size `px`. */
function itemCentre(pos: Cell, px: { w: number; h: number }): FocusPoint {
  return { x: pos.c * CELL_W + px.w / 2, y: pos.r * CELL_H + px.h / 2 };
}

/** Distance (plane px) within which another plane item belongs to the same cluster. */
const FOCUS_CLUSTER_RADIUS = 2 * CELL_W;

/**
 * Point the «back to blocks» button returns to: the plane item cluster that holds
 * the most blocks (a command counts its nested blocks too). If the blocks are too
 * scattered to form a cluster of at least two items, the init section is the fallback.
 */
export function blocksFocus(f: Flow): FocusPoint {
  const initPx = initSectionPixelSize(f.init, f.layout);
  const init = itemCentre(f.initPos, initPx);
  const points: (FocusPoint & { weight: number })[] = [
    { ...init, weight: 1 + countBlocks(f.init) },
  ];
  for (const c of f.commands) {
    const pos = f.layout[c.id] ?? { c: 0, r: 0 };
    points.push({
      ...itemCentre(pos, commandPixelSize(c, f.layout)),
      weight: 1 + countBlocks(c.blocks),
    });
  }
  for (const b of f.standaloneBlocks ?? []) {
    const pos = f.layout[b.id] ?? { c: 0, r: 0 };
    points.push({
      ...itemCentre(pos, blockPixelSize(b, f.layout)),
      weight: 1 + countBlocks([b]),
    });
  }
  let best: FocusPoint = init;
  let bestWeight = 0;
  for (const p of points) {
    let weight = 0;
    let count = 0;
    for (const q of points) {
      if (Math.hypot(p.x - q.x, p.y - q.y) <= FOCUS_CLUSTER_RADIUS) {
        weight += q.weight;
        count += 1;
      }
    }
    if (count >= 2 && weight > bestWeight) {
      bestWeight = weight;
      best = { x: p.x, y: p.y };
    }
  }
  return best;
}

/**
 * Share of the viewport, centred on the camera, in which the block cluster still
 * counts as near the camera. The button shows once the focus point leaves it.
 */
const FOCUS_NEAR_SHARE = 0.5;

/**
 * True when the blocks are far from the camera: the focus point left the middle
 * `FOCUS_NEAR_SHARE` of the viewport (which includes the area past its edge).
 */
export function isFocusFarFromCamera(
  focus: FocusPoint,
  view: CanvasView,
  viewport: { w: number; h: number },
): boolean {
  if (viewport.w <= 0 || viewport.h <= 0) return false;
  const sx = focus.x * view.scale + view.x;
  const sy = focus.y * view.scale + view.y;
  const padX = (viewport.w * (1 - FOCUS_NEAR_SHARE)) / 2;
  const padY = (viewport.h * (1 - FOCUS_NEAR_SHARE)) / 2;
  return sx < padX || sx > viewport.w - padX || sy < padY || sy > viewport.h - padY;
}

/** Camera position that puts the focus point in the middle of the viewport. */
export function viewCentredOn(
  focus: FocusPoint,
  scale: number,
  viewport: { w: number; h: number },
): { x: number; y: number } {
  return { x: viewport.w / 2 - focus.x * scale, y: viewport.h / 2 - focus.y * scale };
}
