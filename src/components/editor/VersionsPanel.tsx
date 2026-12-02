import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Loader2, Plus, Rocket, Undo2 } from "lucide-react";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { diffFlows } from "@/lib/flow-diff";
import { nestedBlocks, type Block, type Flow, type InitBlock } from "@/lib/flow";
import { createBotVersion, getBotVersion, listBotVersions } from "@/lib/versions";
import type { HostingState } from "@/lib/hosting";
import type { BotPermissions, BotRole } from "@/lib/roles";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FlowChanges } from "./FlowChanges";
import { getBlockMeta, getInitMeta } from "./meta";

/** A version the user asked to host: a saved snapshot, or the live editor state (null id). */
export type VersionHostTarget = { versionId: string | null; name: string };

const CURRENT = "current";
type ExpandedId = typeof CURRENT | string;

/**
 * «Версии» tab: the live editor state on top ("Current"), saved flow snapshots
 * below. A version expands into a read-only list of its blocks; every row can
 * be hosted (the editor page asks for confirmation when a bot is already
 * hosted) or restored into the editor after reviewing the diff.
 */
export function VersionsPanel({
  botId,
  flow,
  hosting,
  role,
  permissions,
  onHostVersion,
  onRestoreVersion,
}: {
  botId: string;
  flow: Flow;
  hosting: HostingState | undefined;
  role: BotRole;
  permissions: BotPermissions;
  onHostVersion: (target: VersionHostTarget) => void;
  /** Replaces the live editor flow with a snapshot after the user confirms. */
  onRestoreVersion: (flow: Flow) => void;
}) {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const versions = useQuery({
    queryKey: ["bot-versions", botId],
    queryFn: () => listBotVersions({ data: { botId } }),
  });
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<ExpandedId | null>(null);
  const [flows, setFlows] = useState<Record<string, Flow>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  /** Snapshot waiting for the restore confirmation dialog. */
  const [restoreTarget, setRestoreTarget] = useState<{ name: string; flow: Flow } | null>(null);
  const [restoreLoadingId, setRestoreLoadingId] = useState<string | null>(null);

  const hostingActive = hosting?.status === "running" || hosting?.status === "starting";
  const hostedVersionId = hostingActive ? (hosting?.versionId ?? null) : undefined;
  const canHost = role === "owner" || permissions.host;
  const canEdit = role !== "viewer";

  async function createVersion(e: FormEvent) {
    e.preventDefault();
    const versionName = name.trim();
    if (!versionName || creating) return;
    setCreating(true);
    try {
      await createBotVersion({ data: { botId, name: versionName, flow } });
      setName("");
      toast.success(t.editor.versions.created);
      await qc.invalidateQueries({ queryKey: ["bot-versions", botId] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setCreating(false);
    }
  }

  async function toggle(id: ExpandedId) {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    if (id === CURRENT || flows[id]) return;
    setLoadingId(id);
    try {
      const version = await getBotVersion({ data: { botId, versionId: id } });
      if (!version) {
        toast.error(t.editor.versions.loadError);
        return;
      }
      setFlows((prev) => ({ ...prev, [id]: version.flow }));
    } catch (err) {
      toast.error(localizeServerError(err, t));
      setExpanded(null);
    } finally {
      setLoadingId(null);
    }
  }

  /** Loads a snapshot if needed, then opens the review dialog before touching the editor. */
  async function requestRestore(id: string, versionName: string) {
    if (!canEdit || restoreLoadingId) return;
    setRestoreLoadingId(id);
    try {
      let versionFlow = flows[id];
      if (!versionFlow) {
        const version = await getBotVersion({ data: { botId, versionId: id } });
        if (!version) {
          toast.error(t.editor.versions.loadError);
          return;
        }
        versionFlow = version.flow;
        setFlows((prev) => ({ ...prev, [id]: version.flow }));
      }
      setRestoreTarget({ name: versionName, flow: versionFlow });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setRestoreLoadingId(null);
    }
  }

  function confirmRestore() {
    if (!restoreTarget) return;
    onRestoreVersion(restoreTarget.flow);
    toast.success(t.editor.versions.restored);
    setRestoreTarget(null);
  }

  function formatDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  }

  function restoreButton(id: string, versionName: string) {
    return (
      <button
        type="button"
        onClick={() => void requestRestore(id, versionName)}
        disabled={!canEdit || restoreLoadingId !== null}
        title={canEdit ? t.editor.versions.restore : t.errors.permissionDenied}
        aria-label={t.editor.versions.restore}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        {restoreLoadingId === id ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Undo2 className="h-3.5 w-3.5" />
        )}
      </button>
    );
  }

  function hostButton(hosted: boolean, target: VersionHostTarget) {
    return (
      <button
        type="button"
        onClick={() => onHostVersion(target)}
        disabled={!canHost}
        title={canHost ? t.editor.versions.host : t.errors.permissionDenied}
        className={cn(
          "flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
          canHost ? "hover:bg-secondary" : "cursor-not-allowed opacity-50",
          hosted && "border-emerald-500/60 text-emerald-600",
        )}
      >
        <Rocket className="h-3.5 w-3.5" />
        {t.editor.versions.host}
      </button>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b p-3">
        <p className="text-sm font-semibold">{t.editor.versions.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{t.editor.versions.hint}</p>
        <form onSubmit={createVersion} className="mt-2 flex items-center gap-1.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.editor.versions.namePlaceholder}
            disabled={!canEdit}
            maxLength={30}
            aria-label={t.editor.versions.namePlaceholder}
            className="min-w-0 flex-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!canEdit || creating || !name.trim()}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {creating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {t.editor.versions.create}
          </button>
        </form>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        <VersionCard
          title={t.editor.versions.current}
          meta={t.editor.versions.currentHint}
          hosted={hostedVersionId === null}
          expanded={expanded === CURRENT}
          onToggle={() => void toggle(CURRENT)}
          action={hostButton(hostedVersionId === null, {
            versionId: null,
            name: t.editor.versions.current,
          })}
        >
          <FlowBlocks flow={flow} />
        </VersionCard>

        {versions.isLoading && (
          <p className="flex items-center gap-1.5 p-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t.editor.loading}
          </p>
        )}
        {versions.error && (
          <p className="p-2 text-xs text-destructive">{t.editor.versions.loadError}</p>
        )}
        {!versions.isLoading && !versions.error && (versions.data?.length ?? 0) === 0 && (
          <p className="p-2 text-xs text-muted-foreground">{t.editor.versions.empty}</p>
        )}

        {versions.data?.map((version) => {
          const hosted = hostedVersionId === version.id;
          const blocks = flows[version.id];
          return (
            <VersionCard
              key={version.id}
              title={version.name}
              meta={formatDate(version.created_at)}
              hosted={hosted}
              expanded={expanded === version.id}
              onToggle={() => void toggle(version.id)}
              action={
                <div className="flex shrink-0 items-center gap-1">
                  {restoreButton(version.id, version.name)}
                  {hostButton(hosted, { versionId: version.id, name: version.name })}
                </div>
              }
            >
              {loadingId === version.id || !blocks ? (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t.editor.loading}
                </p>
              ) : (
                <FlowBlocks flow={blocks} />
              )}
            </VersionCard>
          );
        })}
      </div>

      <Dialog
        open={restoreTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.editor.versions.restoreTitle}</DialogTitle>
            <DialogDescription>{restoreTarget?.name}</DialogDescription>
          </DialogHeader>
          <p className="text-xs leading-snug text-muted-foreground">
            {t.editor.versions.restoreHint}
          </p>
          {restoreTarget && <FlowChanges summary={diffFlows(flow, restoreTarget.flow)} />}
          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setRestoreTarget(null)}
              className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              {t.editor.cancel}
            </button>
            <button
              type="button"
              onClick={confirmRestore}
              className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              <Undo2 className="h-4 w-4" />
              {t.editor.versions.restoreConfirm}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VersionCard({
  title,
  meta,
  hosted,
  expanded,
  onToggle,
  action,
  children,
}: {
  title: string;
  meta: string;
  hosted: boolean;
  expanded: boolean;
  onToggle: () => void;
  action: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={cn("rounded-xl border p-2.5", hosted && "border-emerald-500/60 bg-emerald-500/5")}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          title={expanded ? t.editor.versions.hideBlocks : t.editor.versions.showBlocks}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-start gap-1 text-left"
        >
          {expanded ? (
            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{title}</span>
            <span className="block truncate text-[11px] text-muted-foreground">{meta}</span>
            {hosted && (
              <span className="mt-0.5 inline-block rounded-full bg-emerald-500/15 px-1.5 text-[10px] font-semibold text-emerald-600">
                {t.editor.versions.hosted}
              </span>
            )}
          </span>
        </button>
        {action}
      </div>
      {expanded && children}
    </div>
  );
}

/** Read-only block tree of a flow: init blocks, standalone blocks and every command. */
function FlowBlocks({ flow }: { flow: Flow }) {
  const { t } = useTranslation();
  const initMeta = getInitMeta(t);
  const blockMeta = getBlockMeta(t);
  const labelOf = (b: Block | InitBlock): string =>
    blockMeta.find((m) => m.type === b.type)?.label ??
    initMeta.find((m) => m.type === b.type)?.label ??
    b.type;
  const iconOf = (b: Block | InitBlock): ReactNode =>
    blockMeta.find((m) => m.type === b.type)?.icon ?? initMeta.find((m) => m.type === b.type)?.icon;
  const standalone = flow.standaloneBlocks ?? [];
  const commandNames = Object.fromEntries(flow.commands.map((c) => [c.id, c.name.trim()]));

  if (flow.init.length === 0 && flow.commands.length === 0 && standalone.length === 0) {
    return <p className="mt-2 text-xs text-muted-foreground">{t.editor.versions.noBlocks}</p>;
  }

  return (
    <div className="mt-2 space-y-2.5 text-xs">
      {flow.init.length > 0 && (
        <section>
          <p className="mb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t.editor.versions.init}
          </p>
          <ul className="space-y-1">
            {flow.init.map((block) => (
              <BlockLine
                key={block.id}
                block={block}
                labelOf={labelOf}
                iconOf={iconOf}
                commandNames={commandNames}
              />
            ))}
          </ul>
        </section>
      )}
      {standalone.length > 0 && (
        <section>
          <p className="mb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t.editor.versions.standalone}
          </p>
          <ul className="space-y-1">
            {standalone.map((block) => (
              <BlockLine
                key={block.id}
                block={block}
                labelOf={labelOf}
                iconOf={iconOf}
                commandNames={commandNames}
              />
            ))}
          </ul>
        </section>
      )}
      {flow.commands.map((command) => (
        <section key={command.id}>
          <p className="truncate font-semibold">
            <span className="text-muted-foreground">{t.editor.triggers[command.trigger]}</span>
            {" · "}
            {command.trigger === "command" && command.name
              ? `/${command.name}`
              : command.name || "—"}
          </p>
          {command.blocks.length > 0 ? (
            <ul className="mt-1 space-y-1 border-l pl-2">
              {command.blocks.map((block) => (
                <BlockLine
                  key={block.id}
                  block={block}
                  labelOf={labelOf}
                  iconOf={iconOf}
                  commandNames={commandNames}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t.editor.versions.noBlocks}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function BlockLine({
  block,
  labelOf,
  iconOf,
  commandNames,
}: {
  block: Block | InitBlock;
  labelOf: (b: Block | InitBlock) => string;
  iconOf: (b: Block | InitBlock) => ReactNode;
  commandNames: Record<string, string>;
}) {
  const children = nestedBlocks(block);
  const summary = blockSummary(block, commandNames);
  return (
    <li>
      <div className="flex items-start gap-1.5">
        <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:h-3.5 [&_svg]:w-3.5">
          {iconOf(block)}
        </span>
        <span className="min-w-0 break-words">
          <span className="font-medium">{labelOf(block)}</span>
          {summary && <span className="text-muted-foreground"> · {summary}</span>}
        </span>
      </div>
      {children && children.length > 0 && (
        <ul className="mt-1 ml-1.5 space-y-1 border-l pl-2">
          {children.map((child) => (
            <BlockLine
              key={child.id}
              block={child}
              labelOf={labelOf}
              iconOf={iconOf}
              commandNames={commandNames}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Short human-readable hint of a block's content for the version preview. */
function blockSummary(b: Block | InitBlock, commandNames: Record<string, string>): string {
  if ("text" in b && typeof b.text === "string") return clip(b.text);
  if ("question" in b && typeof b.question === "string") return clip(b.question);
  switch (b.type) {
    case "embed":
      return clip(b.title || b.description);
    case "set_variable":
      return b.variable;
    case "http_request":
      return clip(`${b.method} ${b.url}`);
    case "goto":
      return b.command;
    case "delay":
      return `${b.seconds}s`;
    case "fsm_set":
    case "fsm_if":
    case "fsm_listen":
      return b.step;
    case "set_role":
      return b.roleId;
    case "db_insert":
    case "db_update":
    case "db_delete":
    case "db_get":
      return b.table;
    case "db_init":
      return clip(b.tables.map((table) => table.name).join(", "));
    case "admin":
      return String(b.admins.length);
    case "commands_menu":
      return b.all ? "*" : clip(b.commands.map((id) => commandNames[id] ?? id).join(", "));
    default:
      return "";
  }
}

function clip(text: string): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > 60 ? `${single.slice(0, 60)}…` : single;
}
