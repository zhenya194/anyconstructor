import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Boxes,
  History,
  Info,
  KeyRound,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Settings2,
  UserCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type { BotAuditRecord, FlowChangeSummary } from "@/lib/audit";
import { listBotAudit } from "@/lib/audit-api";
import { useTranslation, type Translation } from "@/lib/i18n";
import {
  getJournalEvents,
  subscribeJournalEvents,
  type SimJournalEvent,
  type SimJournalTone,
} from "@/lib/simulator/journal";
import type { TriggerKind } from "@/lib/flow";
import { cn } from "@/lib/utils";
import { getBlockMeta, getInitMeta } from "./meta";

type Filter = "all" | "audit" | "runs" | "errors";
type Row = { key: string; ts: number; audit?: BotAuditRecord; sim?: SimJournalEvent };

const EMPTY_AUDIT: BotAuditRecord[] = [];

const TONE_CLASS: Record<SimJournalTone, string> = {
  error: "text-red-600 dark:text-red-500",
  warn: "text-amber-600 dark:text-amber-500",
  ok: "text-green-600 dark:text-green-500",
  info: "text-muted-foreground",
};

/**
 * «Журнал»: the bot's audit trail (flow edits, co-author invites/cancellations) plus
 * the sandbox execution log (command runs, block triggers, errors) and quick stats.
 */
export function JournalPanel({ botId, active }: { botId: string; active: boolean }) {
  const { t, locale } = useTranslation();
  const [filter, setFilter] = useState<Filter>("all");

  const audit = useQuery({
    queryKey: ["bot-audit", botId],
    queryFn: () => listBotAudit({ data: { botId } }),
    refetchInterval: active ? 10_000 : false,
  });

  const subscribe = useCallback(
    (listener: () => void) => subscribeJournalEvents(botId, listener),
    [botId],
  );
  const getSnapshot = useCallback(() => getJournalEvents(botId), [botId]);
  const simEvents = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Picking the tab should show fresh activity even if the hidden pane mounted long ago.
  const refetchAudit = audit.refetch;
  useEffect(() => {
    if (active) void refetchAudit();
  }, [active, refetchAudit]);

  const auditList = audit.data ?? EMPTY_AUDIT;

  const rows = useMemo(() => {
    const list: Row[] = [];
    for (const record of auditList) {
      const ts = Date.parse(record.created_at);
      // Skip records with unparseable timestamps: NaN would poison the ordering below.
      if (Number.isNaN(ts)) continue;
      list.push({ key: `a:${record.id}`, ts, audit: record });
    }
    for (const event of simEvents) {
      list.push({ key: `s:${event.id}`, ts: event.ts, sim: event });
    }
    return list.sort((a, b) => b.ts - a.ts);
  }, [auditList, simEvents]);

  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (filter === "all") return true;
        if (filter === "audit") return !!row.audit;
        const isError = row.sim?.kind === "note" && row.sim.tone === "error";
        return filter === "errors" ? isError : !!row.sim && !isError;
      }),
    [rows, filter],
  );

  const runCount = simEvents.filter((e) => e.kind === "command").length;
  const errorCount = simEvents.filter((e) => e.kind === "note" && e.tone === "error").length;

  const participantCount = useMemo(() => {
    const keys = new Set<string>();
    for (const a of auditList) keys.add(`user:${a.actor_id ?? a.actor_email ?? "unknown"}`);
    for (const e of simEvents) keys.add(e.actorId ? `sim:${e.actorId}` : "sim:guest");
    return keys.size;
  }, [auditList, simEvents]);

  const commandStats = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const event of simEvents) {
      if (event.kind !== "command" || !event.command) continue;
      const current = map.get(event.command.id);
      const label = commandLabel(event.command);
      map.set(event.command.id, { label, count: (current?.count ?? 0) + 1 });
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [simEvents]);

  const userStats = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    const bump = (key: string, label: string) => {
      const current = map.get(key);
      map.set(key, { label, count: (current?.count ?? 0) + 1 });
    };
    for (const a of auditList) {
      const key = `user:${a.actor_id ?? a.actor_email ?? "unknown"}`;
      bump(key, a.actor_name || a.actor_email || t.journal.guest);
    }
    for (const event of simEvents) {
      const key = event.actorId ? `sim:${event.actorId}` : "sim:guest";
      const label = event.actorId
        ? `${t.journal.simulation} · ${event.actorId}`
        : `${t.journal.simulation} · ${t.journal.guest}`;
      bump(key, label);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [auditList, simEvents, t]);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: t.journal.filterAll },
    { id: "audit", label: t.journal.filterAudit },
    { id: "runs", label: t.journal.filterRuns },
    { id: "errors", label: t.journal.filterErrors },
  ];

  const emptyText =
    filter === "audit"
      ? t.journal.auditEmpty
      : filter === "runs" && simEvents.length === 0
        ? t.journal.simEmpty
        : rows.length === 0
          ? t.journal.empty
          : t.journal.noEvents;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <ScrollText className="h-4 w-4 shrink-0" />
            {t.journal.title}
          </p>
          <p className="truncate text-[10px] text-muted-foreground">{t.journal.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void audit.refetch()}
          title={t.journal.refresh}
          aria-label={t.journal.refresh}
          className="shrink-0 rounded-lg border p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", audit.isFetching && "animate-spin")} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-b px-3 py-2">
        <Stat value={rows.length} label={t.journal.stats.events} />
        <Stat value={runCount} label={t.journal.stats.runs} />
        <Stat value={errorCount} label={t.journal.stats.errors} tone="error" />
        <Stat value={participantCount} label={t.journal.stats.users} />
      </div>

      <details className="border-b px-4 py-1.5 text-xs">
        <summary className="cursor-pointer select-none py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t.journal.commandsTitle} · {t.journal.usersTitle}
        </summary>
        <div className="space-y-2 pb-2">
          <StatsList
            title={t.journal.commandsTitle}
            items={commandStats.slice(0, 5)}
            empty={t.journal.noCommands}
          />
          <StatsList
            title={t.journal.usersTitle}
            items={userStats.slice(0, 5)}
            empty={t.journal.noUsers}
          />
        </div>
      </details>

      <div className="flex gap-1 overflow-x-auto border-b px-3 py-2">
        {filters.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={cn(
              "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
              filter === item.id
                ? "border-primary bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {audit.isLoading && rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t.journal.loading}</p>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          filtered.map((row) => <EventRow key={row.key} row={row} t={t} locale={locale} />)
        )}
      </div>
    </div>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone?: "error" }) {
  return (
    <div className="rounded-lg border bg-secondary/30 px-2 py-1.5">
      <p
        className={cn(
          "text-sm font-bold leading-none",
          tone === "error" && value > 0 && "text-red-600 dark:text-red-500",
        )}
      >
        {value}
      </p>
      <p className="mt-1 truncate text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}

function StatsList({
  title,
  items,
  empty,
}: {
  title: string;
  items: { label: string; count: number }[];
  empty: string;
}) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{empty}</p>
      ) : (
        items.map((item) => (
          <p key={item.label} className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="truncate">{item.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">{item.count}</span>
          </p>
        ))
      )}
    </div>
  );
}

function EventRow({ row, t, locale }: { row: Row; t: Translation; locale: string }) {
  const time = Number.isFinite(row.ts)
    ? new Date(row.ts).toLocaleString(locale, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const view = row.audit ? auditView(row.audit, t) : simView(row.sim!, t);
  return (
    <div className="flex gap-2 border-b px-4 py-2.5 last:border-b-0">
      <span className={cn("mt-0.5 shrink-0", view.toneClass)}>{view.icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className={cn("truncate text-xs font-semibold", view.toneClass)}>{view.title}</p>
          <time className="shrink-0 text-[10px] text-muted-foreground">{time}</time>
        </div>
        {view.detail && (
          <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] text-muted-foreground">
            {view.detail}
          </p>
        )}
        {view.actor && (
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{view.actor}</p>
        )}
      </div>
    </div>
  );
}

function auditView(record: BotAuditRecord, t: Translation) {
  const base = { toneClass: "", actor: record.actor_name || record.actor_email || t.journal.guest };
  switch (record.action) {
    case "bot_renamed":
      return {
        ...base,
        icon: <Pencil className="h-3.5 w-3.5" />,
        title: t.journal.actionRenamed,
        detail: record.subject,
      };
    case "flow_updated":
      return {
        ...base,
        icon: <History className="h-3.5 w-3.5" />,
        title: t.journal.actionFlowUpdated,
        detail: flowSummary(record.meta, t),
      };
    case "collaborator_invited":
      return {
        ...base,
        icon: <UserPlus className="h-3.5 w-3.5" />,
        title: t.journal.actionInvited,
        detail: record.subject,
      };
    case "invite_cancelled":
      return {
        ...base,
        icon: <UserMinus className="h-3.5 w-3.5" />,
        title: t.journal.actionInviteCancelled,
        detail: record.subject,
      };
    case "collaborator_removed":
      return {
        ...base,
        icon: <UserMinus className="h-3.5 w-3.5" />,
        title: t.journal.actionCollaboratorRemoved,
        detail: record.subject,
      };
    case "invite_accepted":
      return {
        ...base,
        icon: <UserCheck className="h-3.5 w-3.5" />,
        title: t.journal.actionInviteAccepted,
        detail: record.subject,
      };
    case "secret_saved":
      return {
        ...base,
        icon: <KeyRound className="h-3.5 w-3.5" />,
        title: t.journal.actionSecretSaved,
        detail: record.subject,
      };
    case "secret_deleted":
      return {
        ...base,
        icon: <KeyRound className="h-3.5 w-3.5" />,
        title: t.journal.actionSecretDeleted,
        detail: record.subject,
      };
    default:
      return {
        ...base,
        icon: <Info className="h-3.5 w-3.5" />,
        title: record.action,
        detail: record.subject,
      };
  }
}

function simView(event: SimJournalEvent, t: Translation) {
  const command = event.command ? commandLabel(event.command) : null;
  const actor = event.actorId
    ? `${t.journal.simulation} · ${event.actorId}`
    : `${t.journal.simulation} · ${t.journal.guest}`;
  const tone = TONE_CLASS[event.tone];
  switch (event.kind) {
    case "command":
      return {
        icon: <Play className="h-3.5 w-3.5" />,
        title: command ?? t.journal.commandRun,
        detail: t.journal.commandRun,
        actor,
        toneClass: "",
      };
    case "block":
      return {
        icon: <Boxes className="h-3.5 w-3.5" />,
        title: blockLabel(event.blockType, t),
        detail: command ?? t.journal.init,
        actor: "",
        toneClass: "",
      };
    case "user":
      return {
        icon: <MessageSquare className="h-3.5 w-3.5" />,
        title: t.journal.userMessage,
        detail: event.text,
        actor,
        toneClass: "",
      };
    case "note":
      return {
        icon:
          event.tone === "error" ? (
            <AlertTriangle className="h-3.5 w-3.5" />
          ) : (
            <Info className="h-3.5 w-3.5" />
          ),
        title: event.tone === "error" ? t.journal.error : t.journal.note,
        detail: event.text,
        actor,
        toneClass: tone,
      };
    case "init":
      return {
        icon: <Settings2 className="h-3.5 w-3.5" />,
        title: t.journal.init,
        detail: blockLabel(event.blockType, t),
        actor: "",
        toneClass: "",
      };
    case "reset":
      return {
        icon: <RotateCcw className="h-3.5 w-3.5" />,
        title: t.journal.reset,
        detail: "",
        actor: "",
        toneClass: "",
      };
    default:
      return {
        icon: <Info className="h-3.5 w-3.5" />,
        title: event.text,
        detail: "",
        actor: "",
        toneClass: "",
      };
  }
}

/** "/start" for slash commands, "⚡pay" for callbacks, the plain matched text otherwise. */
function commandLabel(command: { name: string; trigger: TriggerKind }): string {
  const name = command.name.trim() || "-";
  if (command.trigger === "command") return `/${name}`;
  if (command.trigger === "callback") return `⚡${name}`;
  return name;
}

function blockLabel(type: SimJournalEvent["blockType"], t: Translation): string {
  if (!type) return t.journal.blockRun;
  const meta = [...getBlockMeta(t), ...getInitMeta(t)].find((item) => item.type === type);
  return meta?.label ?? type;
}

function flowSummary(meta: FlowChangeSummary | null, t: Translation): string {
  if (!meta) return "";
  const parts = [
    `${t.journal.summaryCommands}: ${meta.commandsBefore} → ${meta.commandsAfter}`,
    `${t.journal.summaryBlocks}: ${meta.blocksBefore} → ${meta.blocksAfter}`,
  ];
  if (meta.addedCommands.length > 0) {
    parts.push(`${t.journal.added}: ${meta.addedCommands.map((n) => n || "—").join(", ")}`);
  }
  if (meta.removedCommands.length > 0) {
    parts.push(`${t.journal.removed}: ${meta.removedCommands.map((n) => n || "—").join(", ")}`);
  }
  if (meta.editedCommands.length > 0) {
    parts.push(`${t.journal.edited}: ${meta.editedCommands.map((n) => n || "—").join(", ")}`);
  }
  if (meta.initChanged) parts.push(t.journal.initChanged);
  return parts.join(" · ");
}
