import { useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  BarChart3,
  Database,
  Eye,
  FlaskConical,
  History,
  KeyRound,
  MessageCircle,
  ScrollText,
  Sparkles,
  Users,
} from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { botDataCopy } from "@/lib/i18n/bot-data-copy";
import { cn } from "@/lib/utils";
import type { Flow, Platform } from "@/lib/flow";
import type { DbSchemaChange } from "@/lib/flow";
import type { HostingState } from "@/lib/hosting";
import type { BotPermissions, BotRole } from "@/lib/roles";
import { EditorPreview } from "./EditorPreview";
import { EditorSandbox } from "./EditorSandbox";
import { CollaboratorsPanel } from "./CollaboratorsPanel";
import { SecretsPanel } from "./SecretsPanel";
import { JournalPanel } from "./JournalPanel";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { ChatPanel } from "@/components/ChatPanel";
import { AiPanel } from "./AiPanel";
import { VersionsPanel, type VersionHostTarget } from "./VersionsPanel";
import { BotDataPanel } from "./BotDataPanel";

/**
 * Right sidebar with eight tabs:
 * - «Предпросмотр» — static per-block rendering of the selected command;
 * - «Песочница» — a real in-browser run of the flow (the bot itself never starts);
 * - «Данные» — tables and users of the running bot (the SQLite file it creates);
 * - «Соавторы» — the bot's co-authors: list, pending invites, invite form;
 * - «Секреты» — the bot's API keys/tokens (encrypted on the server);
 * - «Журнал» — audit trail plus sandbox execution log and statistics;
 * - «Аналитика» — simple all-time counters for the hosted bot;
 * - «Чат» — team channel, private notes and direct messages;
 * - «ИИ» — the AI assistant: answers questions and edits the project for you;
 * - «Версии» — saved flow snapshots with block previews and per-version hosting.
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
  permissions,
  hosting,
  onResizeStart,
  onAiFlowApplied,
  flushPendingChanges,
  onHostVersion,
  onRestoreVersion,
  onSchemaChange,
}: {
  flow: Flow;
  previewId: string | undefined;
  onSelect: (id: string) => void;
  botName: string;
  platform: Platform;
  botId: string;
  role: BotRole;
  /** The current user's effective granular permissions. */
  permissions: BotPermissions;
  /** Live hosting state, so the versions list can mark the hosted snapshot. */
  hosting: HostingState | undefined;
  /** Pointer-down on the left-edge grip; the parent drives the grid column width. */
  onResizeStart: (e: ReactPointerEvent<HTMLDivElement>) => void;
  /** Applies an AI-persisted flow and its revision to the editor state (one undo step). */
  onAiFlowApplied: (flow: Flow, updatedAt: string) => void;
  /** Saves pending editor edits so the AI starts from the latest state. */
  flushPendingChanges: () => Promise<void>;
  /** Opens hosting for a saved snapshot (or the live flow when versionId is null). */
  onHostVersion: (target: VersionHostTarget) => void;
  /** Replaces the editor flow with a saved snapshot (one undo step, not saved yet). */
  onRestoreVersion: (flow: Flow) => void;
  /** Applies a table schema change from the «Данные» tab (one undo step). */
  onSchemaChange?: (change: DbSchemaChange) => boolean;
}) {
  const { t, locale } = useTranslation();
  const botData = botDataCopy(locale);
  // Without the `data` grant a co-author must not even see the tab; the server
  // functions check the same capability, so hiding it is not the only guard.
  const canReadData = role === "owner" || permissions.data;
  const [tab, setTab] = useState<
    | "preview"
    | "sandbox"
    | "data"
    | "collab"
    | "secrets"
    | "journal"
    | "analytics"
    | "chat"
    | "ai"
    | "versions"
  >("preview");

  return (
    <aside className="relative flex min-h-0 flex-col border-t lg:border-t-0 lg:border-l">
      {/* Drag grip that widens/narrows the whole panel (desktop only). */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t.editor.resizePanel}
        title={t.editor.resizePanel}
        onPointerDown={onResizeStart}
        className="group absolute top-0 -left-1 z-20 hidden h-full w-2 cursor-col-resize touch-none items-center justify-center lg:flex"
      >
        <div className="h-full w-px bg-transparent transition-colors group-hover:bg-primary/70" />
      </div>
      <div className="p-2 pb-0">
        {/* Icon-only strip: the panel titles already name each tab, so the strip
            carries no label text and stays one compact row. */}
        <div
          className="flex items-center gap-0.5 rounded-xl border bg-secondary/60 p-1"
          role="tablist"
          aria-label={t.editor.sandbox.title}
        >
          {(
            [
              { id: "preview", label: t.editor.preview, icon: Eye },
              { id: "sandbox", label: t.editor.sandbox.title, icon: FlaskConical },
              ...(canReadData
                ? [{ id: "data" as const, label: botData.title, icon: Database }]
                : []),
              { id: "collab", label: t.collab.title, icon: Users },
              { id: "secrets", label: t.editor.secrets.title, icon: KeyRound },
              { id: "journal", label: t.journal.title, icon: ScrollText },
              { id: "analytics", label: t.analytics.title, icon: BarChart3 },
              { id: "chat", label: t.chat.title, icon: MessageCircle },
              { id: "ai", label: t.ai.title, icon: Sparkles },
              { id: "versions", label: t.editor.versions.title, icon: History },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-label={label}
              onClick={() => setTab(id)}
              title={label}
              className={cn(
                "flex h-8 min-w-0 flex-1 items-center justify-center rounded-lg transition-colors",
                tab === id
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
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
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "data" && "hidden")}>
        <BotDataPanel
          botId={botId}
          flow={flow}
          role={role}
          active={tab === "data"}
          onSchemaChange={onSchemaChange}
        />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "collab" && "hidden")}>
        <CollaboratorsPanel botId={botId} role={role} permissions={permissions} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "secrets" && "hidden")}>
        <SecretsPanel botId={botId} role={role} permissions={permissions} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "journal" && "hidden")}>
        <JournalPanel botId={botId} active={tab === "journal"} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "analytics" && "hidden")}>
        <AnalyticsPanel botId={botId} active={tab === "analytics"} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "chat" && "hidden")}>
        <ChatPanel botId={botId} active={tab === "chat"} />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "ai" && "hidden")}>
        <AiPanel
          botId={botId}
          active={tab === "ai"}
          flow={flow}
          onApplyFlow={onAiFlowApplied}
          flushPendingChanges={flushPendingChanges}
        />
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "versions" && "hidden")}>
        <VersionsPanel
          botId={botId}
          flow={flow}
          hosting={hosting}
          role={role}
          permissions={permissions}
          onHostVersion={onHostVersion}
          onRestoreVersion={onRestoreVersion}
        />
      </div>
    </aside>
  );
}
