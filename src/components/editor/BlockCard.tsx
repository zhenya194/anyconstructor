import type {
  ReactNode,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { Copy, Trash2 } from "lucide-react";
import { CARD_PAD, isContainerBlock, type Block, type InitBlock } from "@/lib/flow";
import { blockTone } from "./meta";
import { IconBtn } from "./IconBtn";
import { DragGrip } from "./DragGrip";
import { useEditor } from "./EditorContext";
import { useTranslation } from "@/lib/i18n";

/**
 * Shared tile chrome for blocks on a grid (command blocks, nested «Если админ» blocks, init blocks).
 * Leaf blocks are a single card. Container blocks are a node card (header, settings and
 * «add block» footer) with their children drawn as separate cards below it and linked
 * by connector lines (see TileGrid's `connectors`).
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
  onPortClick,
}: {
  b: Block | InitBlock;
  order: number;
  /** Omit to hide the drag grip (non-draggable block). */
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
  onPortClick?: (nodeId: string, portType: "in" | "out") => void;
}) {
  const { selectedIds, toggleSelect, duplicateBlocks } = useEditor();
  const { t } = useTranslation();
  const selected = selectedIds.has(b.id);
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
    toggleSelect(b.id, e.ctrlKey || e.metaKey);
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
  const ports = (
    <>
      <div
        data-port={`${b.id}:in`}
        data-port-type="in"
        data-node-id={b.id}
        title="Вход / Input"
        onClick={(e) => {
          e.stopPropagation();
          onPortClick?.(b.id, "in");
        }}
        className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-primary bg-background shadow-md transition-all hover:scale-125 hover:bg-primary/20 active:scale-95"
      >
        <div className="h-2 w-2 rounded-full bg-primary" />
      </div>
      <div
        data-port={`${b.id}:out`}
        data-port-type="out"
        data-node-id={b.id}
        title="Выход / Output (потяните или нажмите, чтобы связать)"
        onPointerDown={(e) => {
          e.stopPropagation();
          onPortPointerDown?.(e, b.id, "out");
        }}
        onClick={(e) => {
          e.stopPropagation();
          onPortClick?.(b.id, "out");
        }}
        className="absolute -bottom-3 left-1/2 -translate-x-1/2 z-20 flex h-6 w-6 cursor-crosshair items-center justify-center rounded-full border-2 border-primary bg-background shadow-md transition-all hover:scale-125 hover:bg-primary/20 active:scale-95"
      >
        <div className="h-2 w-2 rounded-full bg-primary" />
      </div>
    </>
  );

  if (!unpacked) {
    return (
      <div
        data-block-id={b.id}
        onClick={onSelect}
        className={`relative flex flex-col rounded-xl border bg-background ${
          selected ? "ring-2 ring-primary border-primary" : ""
        }`}
        style={{ width, height }}
      >
        {ports}
        {dragPayload ? <DragGrip payload={dragPayload} label={label} /> : null}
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
      onClick={onSelect}
      className="relative flex flex-col"
      style={{ width, height }}
    >
      <div
        className={`relative rounded-xl border bg-background ${
          selected ? "ring-2 ring-primary border-primary" : ""
        }`}
      >
        {ports}
        {dragPayload ? <DragGrip payload={dragPayload} label={label} /> : null}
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
