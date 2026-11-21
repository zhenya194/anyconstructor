import type { Translation } from "@/lib/i18n";
import type { ContainerBlock } from "@/lib/flow";

/** Visual flavour of one container's nested grid and footer. */
export type NestedOptions = {
  accent: "orange" | "green";
  emptyText: string;
  footerNote: string;
};

/** Container-specific labels, so nested tiles can render their own footer outside NestedBlocks. */
export function nestedOptions(t: Translation, b: ContainerBlock): NestedOptions {
  switch (b.type) {
    case "admin_if":
      return {
        accent: "orange",
        emptyText: t.blocks.admin.emptyText,
        footerNote: t.blocks.admin.footerNote,
      };
    case "fsm_if":
      return {
        accent: "green",
        emptyText: t.blocks.fsm.ifEmptyText,
        footerNote: t.blocks.fsm.ifFooterNote,
      };
    case "fsm_listen":
      return {
        accent: "green",
        emptyText: t.blocks.fsm.listenEmptyText,
        footerNote: t.blocks.fsm.listenFooterNote,
      };
  }
}
