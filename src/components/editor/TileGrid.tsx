import type { DragEvent, ReactNode } from "react";
import {
  CELL_H,
  CELL_W,
  blockFootprint,
  blockPixelSize,
  gridExtent,
  gridPixelSize,
  placedItems,
  stackedBlocks,
  stackedPixelSize,
  type Block,
  type InitBlock,
  type Layout,
} from "@/lib/flow";
import { dropTargetDataset, sameDropTarget, type DropTarget } from "./constants";
import { useEditor } from "./EditorContext";

export function TileGrid({
  items,
  layout,
  onDropCell,
  renderTile,
  empty,
  target,
  stack,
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
}) {
  const { dropTarget } = useEditor();
  const active = sameDropTarget(target, dropTarget);
  const placed = stack ? null : placedItems(items, layout, (x) => blockFootprint(x, layout));
  const stacked = stack ? stackedBlocks(items, layout) : null;
  const size = stack ? stackedPixelSize(items, layout) : gridPixelSize(gridExtent(placed ?? []));
  return (
    <div
      data-grid
      {...(target ? dropTargetDataset(target) : {})}
      className={`relative rounded-xl transition-shadow ${active ? "ring-2 ring-primary" : ""}`}
      style={{ width: size.w, height: size.h }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDropCell(e, e.currentTarget as HTMLElement);
      }}
    >
      {items.map((it, i) => {
        const box = blockPixelSize(it, layout);
        const pos = stacked
          ? { left: 0, top: stacked[i]!.top }
          : {
              left: (layout[it.id] ?? { c: 0, r: 0 }).c * CELL_W,
              top: (layout[it.id] ?? { c: 0, r: 0 }).r * CELL_H,
            };
        return (
          <div
            key={it.id}
            className="absolute"
            style={{ left: pos.left, top: pos.top, width: box.w, height: box.h }}
          >
            {renderTile(it, i)}
          </div>
        );
      })}
      {items.length === 0 && empty}
    </div>
  );
}
