import type { ReactNode } from "react";
import { Minus, Plus, Pencil } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import type { FlowChangeSummary } from "@/lib/flow-diff";

/**
 * Compact read-only change list shared by the AI proposal card and the version
 * restore dialog. Counts use +/−/~ so the summary stays short in every locale;
 * command names are listed for the added/removed/changed handlers.
 */
export function FlowChanges({ summary }: { summary: FlowChangeSummary }) {
  const { t } = useTranslation();
  if (!summary.hasChanges) return null;

  return (
    <div className="mt-2 space-y-2 text-xs">
      <ChangeGroup
        label={t.editor.triggers.command}
        added={summary.commands.added.length}
        removed={summary.commands.removed.length}
        changed={summary.commands.changed.length}
        names={
          <ul className="mt-1 space-y-0.5">
            {summary.commands.added.map((c) => (
              <ChangeName key={`a-${c.id}`} icon={<Plus />} tone="added" name={c.label} />
            ))}
            {summary.commands.removed.map((c) => (
              <ChangeName key={`r-${c.id}`} icon={<Minus />} tone="removed" name={c.label} />
            ))}
            {summary.commands.changed.map((c) => (
              <ChangeName key={`c-${c.id}`} icon={<Pencil />} tone="changed" name={c.label} />
            ))}
          </ul>
        }
      />
      <ChangeGroup
        label={t.editor.block}
        added={summary.blocks.added}
        removed={summary.blocks.removed}
        changed={summary.blocks.changed}
      />
      <ChangeGroup
        label={t.editor.versions.init}
        added={summary.init.added}
        removed={summary.init.removed}
        changed={summary.init.changed}
      />
    </div>
  );
}

const TONE = {
  added: "text-emerald-600",
  removed: "text-destructive",
  changed: "text-amber-600",
} as const;

function ChangeGroup({
  label,
  added,
  removed,
  changed,
  names,
}: {
  label: string;
  added: number;
  removed: number;
  changed: number;
  names?: ReactNode;
}) {
  if (added === 0 && removed === 0 && changed === 0) return null;
  return (
    <section>
      <p className="flex items-center gap-1.5 font-semibold">
        <span>{label}</span>
        {added > 0 && <span className="text-emerald-600">+{added}</span>}
        {removed > 0 && <span className="text-destructive">−{removed}</span>}
        {changed > 0 && <span className="text-amber-600">~{changed}</span>}
      </p>
      {names}
    </section>
  );
}

function ChangeName({
  icon,
  tone,
  name,
}: {
  icon: ReactNode;
  tone: keyof typeof TONE;
  name: string;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={`shrink-0 [&_svg]:h-3 [&_svg]:w-3 ${TONE[tone]}`}>{icon}</span>
      <span className="truncate">{name}</span>
    </li>
  );
}
