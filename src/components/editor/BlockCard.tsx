import type { ReactNode } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import type { Block, InitBlock } from "@/lib/flow";
import { DND } from "./constants";
import { blockTone } from "./meta";
import { IconBtn } from "./IconBtn";

/** Shared tile chrome for blocks on a grid (command blocks, nested «Если админ» blocks, init blocks). */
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
}: {
  b: Block | InitBlock;
  order: number;
  dragPayload: string;
  onDelete: () => void;
  width: number;
  height: number;
  body: ReactNode;
  label: string;
  icon: ReactNode;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData(DND, dragPayload);
      }}
      className="flex flex-col rounded-xl border bg-background"
      style={{ width, height }}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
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
        <IconBtn label="Удалить блок" onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
        </IconBtn>
      </div>
      <div className="flex-1 overflow-y-auto p-3">{body}</div>
    </div>
  );
}
