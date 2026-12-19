import type { Block, InitBlock } from "@/lib/flow";

/** Input classes shared by the block editors' text fields. */
export const field =
  "w-full min-w-0 rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-primary";

/** How a block editor persists changes: mutate the shared flow copy. */
export type BlockEditorUpd = (fn: (x: Block | InitBlock) => void) => void;

/** Props every per-block editor receives. */
export interface BlockEditorProps<B> {
  /** The block being edited, narrowed to its exact type. */
  b: B;
  upd: BlockEditorUpd;
  /** Null for init blocks; command id otherwise. */
  cid: string | null;
}
