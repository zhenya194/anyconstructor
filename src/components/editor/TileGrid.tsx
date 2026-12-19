import { useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import {
  CELL_H,
  CELL_W,
  NODE_GAP,
  blockFootprint,
  blockPixelSize,
  measuredVersion,
  placedItems,
  placedPixelExtent,
  stackedBlocks,
  stackedPixelSize,
  subscribeMeasured,
  type Block,
  type InitBlock,
  type Layout,
} from "@/lib/flow";
import { dropTargetDataset, sameDropTarget, type DropTarget } from "./constants";
import { useEditor } from "./EditorContext";

/**
 * Connector lines from the parent node card down to every child tile.
 * A shared horizontal bus under the parent keeps the fan readable for
 * grids with several columns; a single column gets one straight line.
 */
function Connectors({
  width,
  height,
  links,
}: {
  width: number;
  height: number;
  links: { x: number; top: number }[];
}) {
  if (links.length === 0) return null;
  const parentX = width / 2;
  const busY = NODE_GAP / 2;
  const xs = links.map((c) => c.x);
  const left = Math.min(parentX, ...xs);
  const right = Math.max(parentX, ...xs);
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute left-0 top-0 text-muted-foreground/50"
      width={width}
      height={height}
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={`M ${parentX} 0 V ${busY}`} />
        {right - left > 0.5 && <path d={`M ${left} ${busY} H ${right}`} />}
        {links.map((c, i) => (
          <path key={i} d={`M ${c.x} ${busY} V ${c.top}`} />
        ))}
      </g>
    </svg>
  );
}

export function TileGrid({
  items,
  layout,
  onDropCell,
  renderTile,
  empty,
  target,
  stack,
  connectors,
  connectorLines,
}: {
  items: (Block | InitBlock)[];
  layout: Layout;
  onDropCell: (e: DragEvent, gridEl: HTMLElement) => void;
  renderTile: (item: Block | InitBlock, index: number) => ReactNode;
  empty?: ReactNode;
  /** Identifies this grid as a pointer-drag target; omit to disable highlighting. */
  target?: DropTarget;
  /** Lay children out automatically in a single column (top to bottom), ignoring saved cells. */
  stack?: boolean;
  /** Reserve a gap above the tiles and draw connector lines from the parent node into it. */
  connectors?: boolean;
  /**
   * Draw the connector lines inside the gap. Defaults to `connectors`; a command card turns
   * them off because its blocks are just ordered steps, not nodes linked by a connection.
   */
  connectorLines?: boolean;
}) {
  const { dropTarget } = useEditor();
  // Re-render when a block card reports a new natural height.
  useSyncExternalStore(subscribeMeasured, measuredVersion);
  const active = sameDropTarget(target, dropTarget);
  // Always reserve the connector gap for a block grid: the card math (commandPixelSize /
  // blockPixelSize) includes it, and drop cells are measured against the tile lattice, so an
  // empty grid must not start its tiles higher than a filled one — otherwise the first block
  // dropped into an empty card lands a gap below the pointer.
  const gap = connectors ? NODE_GAP : 0;
  const drawConnectors = connectorLines ?? connectors;
  const placed = stack
    ? null
    : placedItems(
        items,
        layout,
        (x) => blockFootprint(x, layout),
        (x) => blockPixelSize(x, layout),
      );
  const stacked = stack ? stackedBlocks(items, layout) : null;
  const size = stack ? stackedPixelSize(items, layout) : placedPixelExtent(placed ?? []);
  const tiles = items.map((it, i) => {
    const box = blockPixelSize(it, layout);
    const pos = stacked
      ? { left: (size.w - box.w) / 2, top: stacked[i]!.top }
      : {
          left: (layout[it.id] ?? { c: 0, r: 0 }).c * CELL_W,
          top: (layout[it.id] ?? { c: 0, r: 0 }).r * CELL_H,
        };
    return { it, i, box, pos };
  });
  return (
    <div
      data-grid
      data-lattice-top={gap}
      {...(target ? dropTargetDataset(target) : {})}
      className={`relative rounded-xl transition-shadow ${active ? "ring-2 ring-primary" : ""}`}
      style={{ width: size.w, height: size.h + gap }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDropCell(e, e.currentTarget as HTMLElement);
      }}
    >
      {drawConnectors && (
        <Connectors
          width={size.w}
          height={size.h + gap}
          links={tiles.map((t) => ({ x: t.pos.left + t.box.w / 2, top: t.pos.top + gap }))}
        />
      )}
      {tiles.map(({ it, i, box, pos }) => (
        <div
          key={it.id}
          className="absolute"
          style={{ left: pos.left, top: pos.top + gap, width: box.w, height: box.h }}
        >
          {renderTile(it, i)}
        </div>
      ))}
      {items.length === 0 && empty}
    </div>
  );
}
