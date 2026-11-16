import type { PointerEvent as ReactPointerEvent } from "react";
import { useEditor } from "./EditorContext";

/**
 * The only place a block or card can be dragged from: six dots centered on the
 * top edge. Pointer-based dragging (not HTML5 DnD) so nested blocks move live.
 */
export function DragGrip({
  payload,
  label,
  className,
}: {
  /** Payload of the dragged item, e.g. "move:<cmdId>:<blockId>". */
  payload: string;
  /** Accessible name of the drag source. */
  label: string;
  className?: string;
}) {
  const { startBlockDrag } = useEditor();

  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    startBlockDrag(e.nativeEvent, payload, label);
  }

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={onPointerDown}
      className={`absolute left-1/2 top-0 z-10 flex h-5 w-9 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground active:cursor-grabbing ${className ?? ""}`}
    >
      <svg width="16" height="8" viewBox="0 0 16 8" fill="currentColor" aria-hidden="true">
        <circle cx="2.5" cy="2" r="1.4" />
        <circle cx="8" cy="2" r="1.4" />
        <circle cx="13.5" cy="2" r="1.4" />
        <circle cx="2.5" cy="6" r="1.4" />
        <circle cx="8" cy="6" r="1.4" />
        <circle cx="13.5" cy="6" r="1.4" />
      </svg>
    </button>
  );
}
