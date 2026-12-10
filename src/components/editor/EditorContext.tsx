import {
  createContext,
  useContext,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Block, BlockType, Cell, Flow, InitBlock, Platform } from "@/lib/flow";
import type { BotRole } from "@/lib/roles";
import type { DropTarget } from "./constants";

/** Bot fields the editor body needs (already unwrapped/validated). */
export type EditorBot = {
  id: string;
  name: string;
  platform: Platform;
  role: BotRole;
};

export interface EditorContextValue {
  flow: Flow;
  bot: EditorBot;
  updateBlock: (cid: string | null, bid: string, fn: (b: Block) => void) => void;
  updateInit: (bid: string, fn: (b: InitBlock) => void) => void;
  addBlock: (
    type: BlockType,
    opts?: { cid?: string | null; parentId?: string | null; cell?: Cell; standalone?: boolean },
  ) => void;
  onDropToGrid: (e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) => void;
  /** Starts a pointer-based drag of a block/card when its body is dragged. */
  startBlockDrag: (e: ReactPointerEvent | PointerEvent, payload: string) => void;
  /** The grid a pointer-drag is hovering, or null. Drives the highlight rings. */
  dropTarget: DropTarget | null;
  /** Ids of the blocks in the current multi-selection. */
  selectedIds: ReadonlySet<string>;
  /** Block id → color of a collaborator who currently has that block selected. */
  remoteSelections: Record<string, string>;
  /**
   * Selects a block. Plain click selects it alone; `additive` (Ctrl/Cmd+click) toggles it
   * within the current selection.
   */
  toggleSelect: (id: string, additive: boolean) => void;
  /** Replaces the selection with the given ids. */
  replaceSelection: (ids: string[]) => void;
  clearSelection: () => void;
  /** Copies the selection into the editor clipboard. No-op when nothing is selected. */
  copySelection: () => void;
  /** Inserts the clipboard contents into the grid of the last selected block. */
  pasteClipboard: () => void;
  /**
   * Duplicates blocks in place. With `ids`, duplicates exactly those; otherwise the
   * whole current selection.
   */
  duplicateBlocks: (ids?: string[]) => void;
  /** Deletes the selected blocks wherever they live. */
  deleteSelection: () => void;
  /** Selects every block in the context of the selection (its grid, else the last command). */
  selectAll: () => void;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("useEditor must be used within an EditorContext provider");
  return ctx;
}
