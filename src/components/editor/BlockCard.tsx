import {
  useLayoutEffect,
  useRef,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Copy, GripVertical, Trash2 } from "lucide-react";
import {
  CARD_PAD,
  isContainerBlock,
  setMeasuredHeight,
  type Block,
  type InitBlock,
} from "@/lib/flow";
import { blockTone } from "./meta";
import { IconBtn } from "./IconBtn";
import { useEditor } from "./EditorContext";
import { useTranslation } from "@/lib/i18n";
import { PortHandle } from "./PortHandle";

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
  const headerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<() => void>(() => {});
  // Leaf cards grow with their content instead of scrolling inside a fixed tile.
  // Report the natural card height so the grid can reserve enough room below it.
  useLayoutEffect(() => {
    if (unpacked) return;
    const header = headerRef.current;
    const content = contentRef.current;
    if (!header || !content) return;
    const measure = () => {
      // `offsetHeight` is the card's layout height in plane coordinates. Never use
      // `getBoundingClientRect()` here: the canvas is zoomed with a CSS transform, so
      // the rect shrinks when zoomed out and grows when zoomed in. Feeding those scaled
      // numbers back into the flow made block geometry zoom-dependent and made the
      // reflow push blocks below a card down every time the canvas was zoomed in.
      const headerH = header.offsetHeight;
      if (headerH <= 0) return;
      const contentH = content.offsetHeight;
      setMeasuredHeight(b.id, headerH + contentH + 24 + 2);
    };
    measureRef.current = measure;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(content);
    return () => observer.disconnect();
  }, [b.id, unpacked]);
  useLayoutEffect(() => {
    measureRef.current();
  });
  const onSelect = (e: ReactMouseEvent<HTMLDivElement>) => {
    // Menus rendered inside the tile are portaled into <body>: their clicks still bubble
    // here through the React tree, but they are not clicks on the tile.
    if (!e.currentTarget.contains(e.target as Node)) return;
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
    // Same for presses on portaled overlays: the item's DOM node lives outside the tile.
    if (!e.currentTarget.contains(e.target as Node)) return;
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
    <div
      ref={headerRef}
      data-block-header=""
      className="flex min-h-14 min-w-0 cursor-grab items-center gap-2 border-b px-3 py-2 active:cursor-grabbing"
    >
      <span
        data-drag-handle
        title="Перетащите / Drag to move"
        className="-ml-1 flex h-7 w-5 shrink-0 touch-none items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground"
      >
        <GripVertical className="h-4 w-4" />
      </span>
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
      <span className="min-w-0 truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
  const portNodes = (
    <>
      <PortHandle
        nodeId={b.id}
        portType="in"
        {...(onPortPointerDown ? { onPointerDown: onPortPointerDown } : {})}
        className="-top-[22px] left-1/2"
      />
      <PortHandle
        nodeId={b.id}
        portType="out"
        {...(onPortPointerDown ? { onPointerDown: onPortPointerDown } : {})}
        className="-bottom-[22px] left-1/2"
      />
    </>
  );

  if (!unpacked) {
    return (
      <div
        data-block-id={b.id}
        data-drag-root={dragPayload ? "" : undefined}
        onPointerDown={onPointerDown}
        onClick={onSelect}
        className={`relative flex min-w-0 flex-col rounded-xl border bg-background ${
          selected ? "ring-2 ring-primary border-primary" : ""
        }`}
        style={{
          width,
          minHeight: height,
          boxShadow: remoteColor ? `0 0 0 2px ${remoteColor}` : undefined,
        }}
      >
        {portNodes}
        {headerRow}
        <div className="min-w-0 flex-1 overflow-x-hidden p-3">
          <div ref={contentRef} data-block-content="" className="min-w-0">
            {body}
          </div>
        </div>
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
