import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * A connectable port shared by command cards and block tiles.
 *
 * The visible dot is 24 px, but the interactive element is a 44 px square: a
 * 24 px target is too easy to miss, especially on touch screens or when the
 * canvas is zoomed out. The extra transparent ring makes «press the dot and
 * drag to another dot» reliable without changing the visual language.
 *
 * `touch-action: none` stops the browser from turning a touch drag into a
 * page scroll and firing `pointercancel` before the connection completes.
 */
export function PortHandle({
  nodeId,
  portType,
  onPointerDown,
  className = "",
}: {
  nodeId: string;
  portType: "in" | "out";
  onPointerDown?: (e: ReactPointerEvent, nodeId: string, portType: "in" | "out") => void;
  /** Extra positioning classes (e.g. the command port's own offsets). */
  className?: string;
}) {
  const title =
    portType === "in"
      ? "Вход / Input (потяните, чтобы связать)"
      : "Выход / Output (потяните, чтобы связать)";
  return (
    <div
      data-port={`${nodeId}:${portType}`}
      data-port-type={portType}
      data-node-id={nodeId}
      title={title}
      onPointerDown={(e) => {
        // Ports never start a block drag or a canvas marquee.
        e.stopPropagation();
        e.preventDefault();
        // Capture the pointer so the gesture keeps receiving move/up events even when the
        // cursor leaves the port (or the canvas) mid-drag.
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Capture is best-effort: window listeners below still track the pointer.
        }
        onPointerDown?.(e, nodeId, portType);
      }}
      className={`absolute z-30 flex h-11 w-11 -translate-x-1/2 cursor-crosshair touch-none items-center justify-center ${className}`}
    >
      <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-primary bg-background shadow-md transition-all group-hover/port:scale-110 hover:scale-125 hover:bg-primary/20 active:scale-95">
        <div className="h-2 w-2 rounded-full bg-primary" />
      </div>
    </div>
  );
}
