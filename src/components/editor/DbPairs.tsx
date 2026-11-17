import { X } from "lucide-react";
import { normalizeDbName } from "@/lib/flow";
import { dbPairField } from "./constants";
import { IconBtn } from "./IconBtn";
import { useTranslation } from "@/lib/i18n";

/** Column/value pair rows shared by the insert/update/get/delete DB blocks (yellow accent). */
export function DbPairs({
  pairs,
  colPlaceholder,
  valuePlaceholder,
  addLabel,
  max,
  onPatch,
  onAdd,
  onRemove,
}: {
  pairs: { column: string; value: string }[];
  colPlaceholder: string;
  valuePlaceholder: string;
  addLabel: string;
  max: number;
  onPatch: (i: number, patch: { column?: string; value?: string }) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      {pairs.map((p, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={p.column}
            placeholder={colPlaceholder}
            className={dbPairField}
            onChange={(e) => onPatch(i, { column: normalizeDbName(e.target.value) })}
          />
          <input
            value={p.value}
            placeholder={valuePlaceholder}
            className={dbPairField}
            onChange={(e) => onPatch(i, { value: e.target.value })}
          />
          <IconBtn label={t.blocks.dbPairs.removePair} onClick={() => onRemove(i)}>
            <X className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      ))}
      {pairs.length < max && (
        <button
          type="button"
          onClick={onAdd}
          className="rounded-lg border border-dashed border-yellow-500/50 px-3 py-1.5 text-sm text-yellow-600 dark:text-yellow-400"
        >
          {addLabel}
        </button>
      )}
    </div>
  );
}
