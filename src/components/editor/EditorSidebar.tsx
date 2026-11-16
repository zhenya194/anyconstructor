import { useState } from "react";
import { Eye, FlaskConical } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Flow, Platform } from "@/lib/flow";
import { EditorPreview } from "./EditorPreview";
import { EditorSandbox } from "./EditorSandbox";

/**
 * Right sidebar with two tabs:
 * - «Предпросмотр» — static per-block rendering of the selected command;
 * - «Песочница» — a real in-browser run of the flow (the bot itself never starts).
 * Both stay mounted so the sandbox feed survives tab switches.
 */
export function EditorSidebar({
  flow,
  previewId,
  onSelect,
  botName,
  platform,
}: {
  flow: Flow;
  previewId: string | undefined;
  onSelect: (id: string) => void;
  botName: string;
  platform: Platform;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"preview" | "sandbox">("preview");

  return (
    <aside className="flex min-h-0 flex-col border-t lg:border-t-0 lg:border-l">
      <div className="p-2 pb-0">
        <div
          className="flex rounded-full border bg-secondary/60 p-1"
          role="tablist"
          aria-label={t.editor.sandbox.title}
        >
          {(
            [
              { id: "preview", label: t.editor.preview, icon: Eye },
              { id: "sandbox", label: t.editor.sandbox.title, icon: FlaskConical },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                tab === id
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>
      {/* Both panes stay mounted (hidden with CSS) to keep sandbox state alive. */}
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "preview" && "hidden")}>
        <EditorPreview flow={flow} previewId={previewId} onSelect={onSelect} botName={botName} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "sandbox" && "hidden")}>
        <EditorSandbox flow={flow} platform={platform} />
      </div>
    </aside>
  );
}
