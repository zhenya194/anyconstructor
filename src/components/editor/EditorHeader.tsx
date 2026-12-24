import { Link } from "@tanstack/react-router";
import type { FormEvent, RefObject } from "react";
import {
  Check,
  Code,
  Download,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Pencil,
  Rocket,
  Square,
  X,
} from "lucide-react";
import { MailButton } from "@/components/MailButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { HostingState } from "@/lib/hosting";
import type { Translation } from "@/lib/i18n";
import type { WidgetCopy } from "@/lib/i18n/widget-copy";
import type { PresenceUser } from "@/lib/realtime/protocol";
import type { EditorBot } from "./EditorContext";

type Props = {
  t: Translation;
  widget: WidgetCopy;
  previewHref: string;
  onCopyEmbed: () => void;
  botView: EditorBot;
  canEdit: boolean;
  canHost: boolean;
  isDiscord: boolean;
  hostingActive: boolean;
  hostingState: HostingState | undefined;
  hostingStatusLabel: string;
  hostingBusy: boolean;
  renaming: boolean;
  nameValue: string;
  setNameValue: (value: string) => void;
  setRenaming: (value: boolean) => void;
  submitRename: (e: FormEvent) => void;
  renamePending: boolean;
  onlinePeers: PresenceUser[];
  importInputRef: RefObject<HTMLInputElement | null>;
  onExport: () => void;
  onImportFile: (file: File) => void;
  onOpenTemplate: () => void;
  downloading: boolean;
  onOpenDownload: () => void;
  onToggleHost: () => void;
  onOpenHosting: () => void;
  onShowHosting: () => void;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
};

export function EditorHeader({
  t,
  widget,
  previewHref,
  onCopyEmbed,
  botView,
  canEdit,
  canHost,
  isDiscord,
  hostingActive,
  hostingState,
  hostingStatusLabel,
  hostingBusy,
  renaming,
  nameValue,
  setNameValue,
  setRenaming,
  submitRename,
  renamePending,
  onlinePeers,
  importInputRef,
  onExport,
  onImportFile,
  onOpenTemplate,
  downloading,
  onOpenDownload,
  onToggleHost,
  onOpenHosting,
  onShowHosting,
  saving,
  dirty,
  onSave,
}: Props) {
  return (
    <header className="border-b">
      <div className="flex items-center justify-between gap-4 px-6 py-3">
        <div className="flex items-center gap-4">
          <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
            {t.editor.backToBots}
          </Link>
          <div>
            {renaming ? (
              <form onSubmit={submitRename} className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={nameValue}
                  onChange={(e) => setNameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(false);
                  }}
                  maxLength={80}
                  aria-label={t.dashboard.rename}
                  className="rounded-lg border bg-background px-3 py-1 text-sm outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={renamePending || !nameValue.trim()}
                  title={t.dashboard.renameSave}
                  aria-label={t.dashboard.renameSave}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-primary hover:bg-secondary disabled:opacity-40"
                >
                  <Check className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  title={t.dashboard.renameCancel}
                  aria-label={t.dashboard.renameCancel}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <p className="font-semibold">{botView.name}</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setNameValue(botView.name);
                      setRenaming(true);
                    }}
                    title={t.dashboard.rename}
                    aria-label={t.dashboard.rename}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              {isDiscord ? "Discord" : "Telegram"} · {t.editor.draft}
              {hostingActive ? (
                <button
                  type="button"
                  onClick={() => canHost && onOpenHosting()}
                  disabled={!canHost}
                  className="inline-flex items-center gap-1 font-medium text-emerald-600 hover:underline disabled:no-underline"
                >
                  · {hostingStatusLabel}
                </button>
              ) : hostingState?.status === "error" ? (
                <button
                  type="button"
                  onClick={() => canHost && onOpenHosting()}
                  disabled={!canHost}
                  className="inline-flex items-center gap-1 font-medium text-destructive hover:underline disabled:no-underline"
                >
                  · {hostingStatusLabel}
                </button>
              ) : null}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <MailButton />
          <ThemeToggle />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={t.editor.flowMenu}
                aria-label={t.editor.flowMenu}
                className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{t.editor.flowMenu}</DropdownMenuLabel>
              <DropdownMenuItem onClick={onExport}>{t.editor.exportJson}</DropdownMenuItem>
              <DropdownMenuItem disabled={!canEdit} onClick={() => importInputRef.current?.click()}>
                {t.editor.importJson}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onOpenTemplate}>
                {t.editor.saveAsTemplate}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Clear so picking the same file again still fires onChange.
              e.target.value = "";
              if (file) onImportFile(file);
            }}
          />
          {onlinePeers.length > 0 && (
            <div
              className="flex items-center -space-x-2"
              title={t.realtime.online(onlinePeers.length)}
              aria-label={t.realtime.online(onlinePeers.length)}
            >
              {onlinePeers.slice(0, 5).map((peer) => (
                <span
                  key={peer.id}
                  title={peer.name}
                  className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background text-xs font-bold text-white"
                  style={{ background: peer.color }}
                >
                  {(peer.name[0] ?? "?").toUpperCase()}
                </span>
              ))}
              {onlinePeers.length > 5 && (
                <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-secondary text-xs font-semibold text-muted-foreground">
                  +{onlinePeers.length - 5}
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCopyEmbed}
              className="flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              <Code className="h-4 w-4" />
              {widget.embed}
            </button>
            <a
              href={previewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              <ExternalLink className="h-4 w-4" />
              {widget.open}
            </a>
          </div>
          <button
            type="button"
            onClick={onOpenDownload}
            disabled={downloading}
            className="flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading ? t.editor.downloading : t.editor.downloadCode}
          </button>
          {canHost && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleHost}
                disabled={hostingBusy}
                title={hostingActive ? t.editor.hosting.stop : t.editor.hosting.button}
                className={
                  hostingActive
                    ? "flex items-center gap-2 rounded-full border border-destructive/50 px-5 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                    : "flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                }
              >
                {hostingBusy || hostingState?.status === "starting" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : hostingActive ? (
                  <Square className="h-4 w-4" />
                ) : (
                  <Rocket className="h-4 w-4" />
                )}
                {hostingState?.status === "starting"
                  ? t.editor.hosting.starting
                  : hostingActive
                    ? t.editor.hosting.stop
                    : t.editor.hosting.button}
              </button>
              {hostingActive && (
                <button
                  type="button"
                  onClick={onShowHosting}
                  title={t.editor.hosting.title}
                  aria-label={t.editor.hosting.title}
                  className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
                >
                  <Rocket className="h-4 w-4 text-emerald-600" />
                </button>
              )}
            </div>
          )}
          <button
            onClick={onSave}
            disabled={!canEdit || saving || !dirty}
            className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? t.editor.saving : dirty ? t.editor.save : t.editor.saved}
          </button>
        </div>
      </div>
    </header>
  );
}
