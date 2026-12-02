import type {
  ReactNode,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { Copy, Trash2 } from "lucide-react";
import { CARD_PAD, isContainerBlock, type Block, type InitBlock } from "@/lib/flow";
import { blockTone } from "./meta";
import { IconBtn } from "./IconBtn";
import { useEditor } from "./EditorContext";
import { useTranslation } from "@/lib/i18n";

/** Elements that keep their native behaviour instead of starting a block drag. */
const NON_DRAG_TARGET = 'input, textarea, select, button, a, [contenteditable="true"], [data-port]';

/**
 * Shared tile chrome for blocks on a grid (command blocks, nested «Если админ» blocks, init blocks).
 * Leaf blocks are a single card. Container blocks are a node card (header, settings and
 * «add block» footer) with their children drawn as separate cards below it and linked
 * by connector lines (see TileGrid's `connectors`).
 *
 * The whole card is the drag handle: pressing anywhere on the card (except on form
 * controls and ports) and moving starts a live drag of the block. The card follows the
 * cursor one-to-one and lands exactly where the pointer lets go of it.
 */
export function BlockCard({
  b,
  order,
  dragPayload,
  onDelete,
  width,
  height,
  body,
  label,
  icon,
  footer,
  nested,
  onPortPointerDown,
}: {
  b: Block | InitBlock;
  order: number;
  /** Omit to hide dragging for this block (nested children are auto-stacked). */
  dragPayload?: string;
  onDelete: () => void;
  width: number;
  height: number;
  body: ReactNode;
  label: string;
  icon: ReactNode;
  /** Extra controls of the node card (e.g. «Добавить блок» for containers). */
  footer?: ReactNode;
  /** Children grid of a container; drawn below the node card, outside its border. */
  nested?: ReactNode;
  onPortPointerDown?: (e: ReactPointerEvent, nodeId: string, portType: "in" | "out") => void;
}) {
  const {
    selectedIds,
    toggleSelect,
    clearSelection,
    duplicateBlocks,
    startBlockDrag,
    remoteSelections,
  } = useEditor();
  const { t } = useTranslation();
  const selected = selectedIds.has(b.id);
  // Another collaborator's selection of this block, drawn as their colored ring.
  const remoteColor = selected ? undefined : remoteSelections[b.id];
  const unpacked = isContainerBlock(b);
  const onSelect = (e: ReactMouseEvent<HTMLDivElement>) => {
    // Never steal clicks from form controls or buttons inside the tile body.
    if (
      (e.target as HTMLElement).closest(
        'input, textarea, select, button, a, [contenteditable="true"]',
      )
    )
      return;
    e.stopPropagation();
    // A container's wrapper also covers the empty gap and child area below its node
    // card: a click there is a click on empty canvas space, so it drops the selection
    // instead of keeping the container selected.
    if (unpacked && !(e.target as HTMLElement).closest("[data-node-card]")) {
      clearSelection();
      return;
    }
    toggleSelect(b.id, e.ctrlKey || e.metaKey);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(NON_DRAG_TARGET)) return;
    // Children of a container are auto-stacked and drag nothing on their own: let the press
    // bubble up so the container card they belong to follows the cursor.
    if (!dragPayload) return;
    // Keep the parent card from starting its own drag when this card was hit.
    e.stopPropagation();
    if (e.button !== 0) return;
    startBlockDrag(e.nativeEvent, dragPayload);
  };
  const headerRow = (
    <div className="flex min-h-14 items-center gap-2 border-b px-3 py-2">
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
          blockTone(b) === "orange"
            ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
            : blockTone(b) === "yellow"
              ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
              : blockTone(b) === "green"
                ? "bg-green-800/15 text-green-800 dark:text-green-500"
                : "bg-accent text-accent-foreground"
        }`}
      >
        {icon}
      </span>
      <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-[10px] text-muted-foreground">
        {order}
      </span>
      <IconBtn
        label={t.editor.selectionDuplicate}
        onClick={() => {
          // When this tile is part of a multi-selection, duplicate the whole selection.
          duplicateBlocks(selected && selectedIds.size > 1 ? undefined : [b.id]);
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </IconBtn>
      <IconBtn label={t.editor.selectionDelete} onClick={onDelete}>
        <Trash2 className="h-3.5 w-3.5" />
      </IconBtn>
    </div>
  );
  const portClass =
    "absolute z-20 flex h-6 w-6 cursor-crosshair items-center justify-center rounded-full border-2 border-primary bg-background shadow-md transition-all hover:scale-125 hover:bg-primary/20 active:scale-95";
  const portNodes = (
    <>
      <div
        data-port={`${b.id}:in`}
        data-port-type="in"
        data-node-id={b.id}
        title="Вход / Input (потяните, чтобы связать)"
        onPointerDown={(e) => {
          e.stopPropagation();
          onPortPointerDown?.(e, b.id, "in");
        }}
        className={`${portClass} -top-3 left-1/2 -translate-x-1/2`}
      >
        <div className="h-2 w-2 rounded-full bg-primary" />
      </div>
      <div
        data-port={`${b.id}:out`}
        data-port-type="out"
        data-node-id={b.id}
        title="Выход / Output (потяните, чтобы связать)"
        onPointerDown={(e) => {
          e.stopPropagation();
          onPortPointerDown?.(e, b.id, "out");
        }}
        className={`${portClass} -bottom-3 left-1/2 -translate-x-1/2`}
      >
        <div className="h-2 w-2 rounded-full bg-primary" />
      </div>
    </>
  );

  if (!unpacked) {
    return (
      <div
        data-block-id={b.id}
        data-drag-root={dragPayload ? "" : undefined}
        onPointerDown={onPointerDown}
        onClick={onSelect}
        className={`relative flex flex-col rounded-xl border bg-background ${
          selected ? "ring-2 ring-primary border-primary" : ""
        }`}
        style={{ width, height, boxShadow: remoteColor ? `0 0 0 2px ${remoteColor}` : undefined }}
      >
        {portNodes}
        {headerRow}
        <div className="flex-1 overflow-y-auto p-3">{body}</div>
      </div>
    );
  }
  // Container: the node card holds the header, the block settings and its footer
  // controls; children are separate cards below it, connected by the lines TileGrid
  // draws in its top gap.
  return (
    <div
      data-block-id={b.id}
      data-drag-root={dragPayload ? "" : undefined}
      onPointerDown={onPointerDown}
      onClick={onSelect}
      className="relative flex flex-col"
      style={{ width, height }}
    >
      <div
        data-node-card
        className={`relative rounded-xl border bg-background ${
          selected ? "ring-2 ring-primary border-primary" : ""
        }`}
        style={remoteColor ? { boxShadow: `0 0 0 2px ${remoteColor}` } : undefined}
      >
        {portNodes}
        {headerRow}
        {body}
        {footer}
      </div>
      <div className="mx-auto" style={{ width: width - CARD_PAD * 2 }}>
        {nested}
      </div>
    </div>
  );
}
