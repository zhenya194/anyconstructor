import type { DragEvent, ReactNode } from "react";
import {
  CELL_H,
  CELL_W,
  blockFootprint,
  blockPixelSize,
  gridExtent,
  gridPixelSize,
  placedItems,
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
}: {
  items: (Block | InitBlock)[];
  layout: Layout;
  onDropCell: (e: DragEvent, gridEl: HTMLElement) => void;
  renderTile: (item: Block | InitBlock, index: number) => ReactNode;
  empty?: ReactNode;
  /** Identifies this grid as a pointer-drag target; omit to disable highlighting. */
  target?: DropTarget;
}) {
  const { dropTarget } = useEditor();
  const active = sameDropTarget(target, dropTarget);
  const placed = placedItems(items, layout, (x) => blockFootprint(x, layout));
  const size = gridPixelSize(gridExtent(placed));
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
        const pos = layout[it.id] ?? { c: 0, r: 0 };
        const box = blockPixelSize(it, layout);
        return (
          <div
            key={it.id}
            className="absolute"
            style={{ left: pos.c * CELL_W, top: pos.r * CELL_H, width: box.w, height: box.h }}
          >
            {renderTile(it, i)}
          </div>
        );
      })}
      {items.length === 0 && empty}
    </div>
  );
}
