import { Copy, CopyPlus, Trash2 } from "lucide-react";
import type { Translation } from "@/lib/i18n";

type Props = {
  t: Translation;
  count: number;
  onCopy: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export function SelectionToolbar({ t, count, onCopy, onDuplicate, onDelete }: Props) {
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-background px-4 py-2 text-sm shadow-lg">
      <span className="text-muted-foreground">{t.editor.selectedCount(count)}</span>
      <button
        type="button"
        className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-primary hover:bg-secondary"
        title={t.editor.selectionCopyTitle}
        onClick={onCopy}
      >
        <Copy className="h-4 w-4" /> {t.editor.selectionCopy}
      </button>
      <button
        type="button"
        className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-primary hover:bg-secondary"
        title={t.editor.selectionDuplicateTitle}
        onClick={onDuplicate}
      >
        <CopyPlus className="h-4 w-4" /> {t.editor.selectionDuplicate}
      </button>
      <button
        type="button"
        className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-destructive hover:bg-destructive/10"
        title={t.editor.selectionDeleteTitle}
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" /> {t.editor.selectionDelete}
      </button>
    </div>
  );
}
