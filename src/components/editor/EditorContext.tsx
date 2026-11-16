import {
  createContext,
  useContext,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Block, BlockType, Cell, Flow, InitBlock, Platform } from "@/lib/flow";
import type { DropTarget } from "./constants";

/** Bot fields the editor body needs (already unwrapped/validated). */
export type EditorBot = {
  name: string;
  platform: Platform;
  role: "owner" | "editor";
};

export interface EditorContextValue {
  flow: Flow;
  bot: EditorBot;
  updateBlock: (cid: string, bid: string, fn: (b: Block) => void) => void;
  updateInit: (bid: string, fn: (b: InitBlock) => void) => void;
  addBlock: (
    type: BlockType,
    opts?: { cid?: string | null; parentId?: string | null; cell?: Cell },
  ) => void;
  onDropToGrid: (e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) => void;
  /** Starts a pointer-based drag of a block/card (from the 6-dot grip). */
  startBlockDrag: (e: ReactPointerEvent | PointerEvent, payload: string, label: string) => void;
  /** The grid a pointer-drag is hovering, or null. Drives the highlight rings. */
  dropTarget: DropTarget | null;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("useEditor must be used within an EditorContext provider");
  return ctx;
}
