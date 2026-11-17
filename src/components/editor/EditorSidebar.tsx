import { useState } from "react";
import { Eye, FlaskConical, MessageCircle, ScrollText, Users } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Flow, Platform } from "@/lib/flow";
import { EditorPreview } from "./EditorPreview";
import { EditorSandbox } from "./EditorSandbox";
import { CollaboratorsPanel } from "./CollaboratorsPanel";
import { JournalPanel } from "./JournalPanel";
import { ChatPanel } from "@/components/ChatPanel";

/**
 * Right sidebar with five tabs:
 * - «Предпросмотр» — static per-block rendering of the selected command;
 * - «Песочница» — a real in-browser run of the flow (the bot itself never starts);
 * - «Соавторы» — the bot's co-authors: list, pending invites, invite form;
 * - «Журнал» — audit trail plus sandbox execution log and statistics;
 * - «Чат» — team channel, private notes and direct messages.
 * All stay mounted so sandbox and tab state survive tab switches.
 */
export function EditorSidebar({
  flow,
  previewId,
  onSelect,
  botName,
  platform,
  botId,
  role,
}: {
  flow: Flow;
  previewId: string | undefined;
  onSelect: (id: string) => void;
  botName: string;
  platform: Platform;
  botId: string;
  role: "owner" | "editor";
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"preview" | "sandbox" | "collab" | "journal" | "chat">("preview");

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
              { id: "collab", label: t.collab.title, icon: Users },
              { id: "journal", label: t.journal.title, icon: ScrollText },
              { id: "chat", label: t.chat.title, icon: MessageCircle },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              title={label}
              className={cn(
                "flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                tab === id
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>
      {/* Both panes stay mounted (hidden with CSS) to keep sandbox state alive. */}
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "preview" && "hidden")}>
        <EditorPreview flow={flow} previewId={previewId} onSelect={onSelect} botName={botName} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "sandbox" && "hidden")}>
        <EditorSandbox flow={flow} platform={platform} botId={botId} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "collab" && "hidden")}>
        <CollaboratorsPanel botId={botId} role={role} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "journal" && "hidden")}>
        <JournalPanel botId={botId} active={tab === "journal"} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "chat" && "hidden")}>
        <ChatPanel botId={botId} active={tab === "chat"} />
      </div>
    </aside>
  );
}
