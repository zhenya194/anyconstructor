import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Boxes,
  ChevronDown,
  History,
  Info,
  KeyRound,
  ListFilter,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Settings2,
  Terminal,
  UserCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type { BotAuditRecord, FlowChangeSummary } from "@/lib/audit";
import { listBotAudit } from "@/lib/audit-api";
import { getBotHosting, getBotHostingHistory } from "@/lib/hosting";
import { buildUptimeSummary, type UptimeLevel, type UptimeRange } from "@/lib/hosting-uptime";
import { useTranslation, type Translation } from "@/lib/i18n";
import { parseJournalLog, type JournalLogLevel } from "@/lib/journal/logs";
import {
  getJournalEvents,
  subscribeJournalEvents,
  type SimJournalEvent,
  type SimJournalTone,
} from "@/lib/simulator/journal";
import type { TriggerKind } from "@/lib/flow";
import { cn } from "@/lib/utils";
import { SlidingTabs } from "@/components/SlidingTabs";
import { getBlockMeta, getInitMeta } from "./meta";

type Filter = "all" | "audit" | "runs" | "errors";
type View = "events" | "logs" | "errors" | "status";
type LogFilter = "all" | "error" | "warn" | "info";
type Row = { key: string; ts: number; audit?: BotAuditRecord; sim?: SimJournalEvent };
type ErrorItem = { key: string; ts: number | null; title: string; detail: string; actor?: string };

const EMPTY_AUDIT: BotAuditRecord[] = [];

const LEVEL_CLASS: Record<UptimeLevel, string> = {
  up: "bg-green-500",
  degraded: "bg-amber-500",
  down: "bg-red-500",
  unknown: "bg-muted",
};

const TONE_CLASS: Record<SimJournalTone, string> = {
  error: "text-red-600 dark:text-red-500",
  warn: "text-amber-600 dark:text-amber-500",
  ok: "text-green-600 dark:text-green-500",
  info: "text-muted-foreground",
};

const LOG_LEVEL_CLASS: Record<JournalLogLevel, string> = {
  error: "text-red-600 dark:text-red-400",
  warn: "text-amber-600 dark:text-amber-400",
  info: "text-foreground/90",
  debug: "text-muted-foreground",
};

/**
 * «Журнал»: the bot's audit trail (flow edits, co-author invites/cancellations),
 * the sandbox execution log and the hosted bot's live output — with a combined
 * error monitor and quick stats.
 */
export function JournalPanel({ botId, active }: { botId: string; active: boolean }) {
  const { t, locale } = useTranslation();
  const [view, setView] = useState<View>("events");
  const [filter, setFilter] = useState<Filter>("all");
  const [logFilter, setLogFilter] = useState<LogFilter>("all");
  const [logQuery, setLogQuery] = useState("");
  const [range, setRange] = useState<UptimeRange>("24h");

  const audit = useQuery({
    queryKey: ["bot-audit", botId],
    queryFn: () => listBotAudit({ data: { botId } }),
    refetchInterval: active ? 10_000 : false,
  });

  const hosting = useQuery({
    queryKey: ["bot-hosting", botId],
    queryFn: () => getBotHosting({ data: { botId } }),
    enabled: active,
    refetchInterval: active ? 5_000 : false,
  });

  const history = useQuery({
    queryKey: ["bot-hosting-history", botId],
    queryFn: () => getBotHostingHistory({ data: { botId } }),
    enabled: active,
    refetchInterval: active ? 30_000 : false,
  });

  const subscribe = useCallback(
    (listener: () => void) => subscribeJournalEvents(botId, listener),
    [botId],
  );
  const getSnapshot = useCallback(() => getJournalEvents(botId), [botId]);
  const simEvents = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Picking the tab should show fresh activity even if the hidden pane mounted long ago.
  const refetchAudit = audit.refetch;
  const refetchHosting = hosting.refetch;
  const refetchHistory = history.refetch;
  useEffect(() => {
    if (!active) return;
    void refetchAudit();
    void refetchHosting();
    void refetchHistory();
  }, [active, refetchAudit, refetchHosting, refetchHistory]);

  const auditList = audit.data ?? EMPTY_AUDIT;
  const hostingState = hosting.data;
  const logLines = useMemo(
    () => parseJournalLog(hostingState?.logTail ?? ""),
    [hostingState?.logTail],
  );
  const uptime = useMemo(
    () =>
      buildUptimeSummary(history.data?.samples ?? [], range, history.dataUpdatedAt || Date.now()),
    [history.data, history.dataUpdatedAt, range],
  );
  const uptimeLabel = uptime.totalMs > 0 ? `${uptime.uptimePercent.toFixed(1)}%` : "—";
  const logErrorLines = useMemo(
    () => logLines.filter((line) => line.level === "error"),
    [logLines],
  );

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

  // Events are grouped by calendar day so long histories stay scannable.
  const eventGroups = useMemo(() => {
    const groups: { key: string; label: string; rows: Row[] }[] = [];
    for (const row of filtered) {
      const key = new Date(row.ts).toDateString();
      const last = groups[groups.length - 1];
      if (last?.key === key) last.rows.push(row);
      else groups.push({ key, label: dayLabel(row.ts, locale, t), rows: [row] });
    }
    return groups;
  }, [filtered, locale, t]);

  const visibleLogs = useMemo(() => {
    const query = logQuery.trim().toLowerCase();
    return logLines.filter((line) => {
      if (logFilter === "error" && line.level !== "error") return false;
      if (logFilter === "warn" && line.level !== "warn") return false;
      if (logFilter === "info" && line.level !== "info" && line.level !== "debug") return false;
      return !query || line.text.toLowerCase().includes(query);
    });
  }, [logLines, logFilter, logQuery]);

  const simErrorCount = simEvents.filter((e) => e.kind === "note" && e.tone === "error").length;
  const errorItems = useMemo(() => {
    const list: ErrorItem[] = [];
    if (hostingState?.lastError) {
      list.push({
        key: "hosting:last-error",
        ts: hostingState.stoppedAt ? Date.parse(hostingState.stoppedAt) : null,
        title: t.journal.botError,
        detail: hostingState.lastError,
      });
    }
    for (const event of simEvents) {
      if (event.kind !== "note" || event.tone !== "error") continue;
      list.push({
        key: `s:${event.id}`,
        ts: event.ts,
        title: t.journal.error,
        detail: event.text,
        actor: event.actorId
          ? `${t.journal.simulation} · ${event.actorId}`
          : `${t.journal.simulation} · ${t.journal.guest}`,
      });
    }
    for (const line of logErrorLines) {
      list.push({
        key: `l:${line.id}`,
        ts: line.timestamp ? Date.parse(line.timestamp) : null,
        title: t.journal.botError,
        detail: line.text,
      });
    }
    return list.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  }, [hostingState, simEvents, logErrorLines, t]);

  const runCount = simEvents.filter((e) => e.kind === "command").length;
  const errorCount = simErrorCount + logErrorLines.length;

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
  const views: { id: View; label: string; icon: typeof Terminal; count?: number }[] = [
    { id: "events", label: t.journal.viewEvents, icon: ScrollText },
    { id: "logs", label: t.journal.viewLogs, icon: Terminal },
    { id: "errors", label: t.journal.viewErrors, icon: AlertTriangle, count: errorCount },
    { id: "status", label: t.journal.viewStatus, icon: Activity },
  ];
  const rangeTabs: { id: UptimeRange; label: string }[] = [
    { id: "24h", label: t.journal.statusRange24h },
    { id: "7d", label: t.journal.statusRange7d },
  ];
  const logFilters: { id: LogFilter; label: string }[] = [
    { id: "all", label: t.journal.logsLevelAll },
    { id: "error", label: t.journal.logsLevelErrors },
    { id: "warn", label: t.journal.logsLevelWarnings },
    { id: "info", label: t.journal.logsLevelInfo },
  ];
  // Views keep their icons in the shared sliding pill, same as the marketplace picker.
  const viewTabs = views.map(({ id, label, icon: Icon, count }) => ({
    id,
    label,
    icon: <Icon className="h-3.5 w-3.5 shrink-0" />,
    ...(count ? { count } : {}),
  }));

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
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ScrollText className="h-4 w-4 shrink-0 text-primary" />
            {t.journal.title}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void audit.refetch();
            void hosting.refetch();
            void history.refetch();
          }}
          title={t.journal.refresh}
          aria-label={t.journal.refresh}
          className="shrink-0 rounded-lg border p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <RefreshCw
            className={cn(
              "h-4 w-4",
              (audit.isFetching || hosting.isFetching || history.isFetching) && "animate-spin",
            )}
          />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 border-b px-3 py-2">
        <Stat value={rows.length} label={t.journal.stats.events} />
        <Stat value={runCount} label={t.journal.stats.runs} />
        <Stat value={errorCount} label={t.journal.stats.errors} tone="error" />
      </div>

      <div className="border-b px-3 py-2">
        <SlidingTabs
          className="w-full"
          size="sm"
          stretch
          items={viewTabs}
          value={view}
          onChange={setView}
          ariaLabel={t.journal.title}
        />
      </div>

      {view === "events" && (
        <>
          <div className="border-b px-3 py-2">
            <SlidingTabs
              size="sm"
              items={filters}
              value={filter}
              onChange={setFilter}
              ariaLabel={t.journal.filterAll}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {audit.isLoading && rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {t.journal.loading}
              </p>
            ) : eventGroups.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
            ) : (
              eventGroups.map((group) => (
                <section key={group.key}>
                  <h3 className="sticky top-0 z-10 border-b bg-background/95 px-4 py-1.5 text-sm font-semibold uppercase tracking-wider text-primary backdrop-blur">
                    {group.label}
                  </h3>
                  {group.rows.map((row) => (
                    <EventRow key={row.key} row={row} t={t} locale={locale} />
                  ))}
                </section>
              ))
            )}
          </div>

          <details className="border-t px-4 py-2 text-sm">
            <summary className="flex cursor-pointer select-none items-center gap-1.5 py-1 font-semibold text-muted-foreground">
              <ListFilter className="h-3.5 w-3.5" />
              {t.journal.commandsTitle} · {t.journal.usersTitle} · {participantCount}{" "}
              {t.journal.stats.users.toLowerCase()}
            </summary>
            <div className="space-y-3 pb-2 pt-1">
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
        </>
      )}

      {view === "logs" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-2 border-b px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">{t.journal.logsStatus}</span>
                <HostingBadge status={hostingState?.status} t={t} />
                {hostingState?.pid != null && (
                  <span className="text-muted-foreground">PID {hostingState.pid}</span>
                )}
              </span>
              {logErrorLines.length > 0 && (
                <span className="font-semibold text-red-600 dark:text-red-400">
                  {t.journal.logsErrorsCount(logErrorLines.length)}
                </span>
              )}
            </div>
            <label className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 focus-within:border-primary">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                value={logQuery}
                onChange={(event) => setLogQuery(event.target.value)}
                placeholder={t.journal.logsSearch}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            <SlidingTabs
              size="sm"
              items={logFilters}
              value={logFilter}
              onChange={setLogFilter}
              ariaLabel={t.journal.logsStatus}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto font-mono text-sm">
            {!hostingState?.logTail ? (
              <p className="px-4 py-8 text-center font-sans text-sm text-muted-foreground">
                {hostingState?.status === "stopped" ? t.journal.logsNoHosting : t.journal.logsEmpty}
              </p>
            ) : visibleLogs.length === 0 ? (
              <p className="px-4 py-8 text-center font-sans text-sm text-muted-foreground">
                {t.journal.logsNoMatches}
              </p>
            ) : (
              visibleLogs.map((line, index) => (
                <div
                  key={line.id}
                  className={cn(
                    "flex gap-2 border-b border-border/50 px-3 py-1.5",
                    line.level === "error" && "bg-red-500/5",
                    line.level === "warn" && "bg-amber-500/5",
                  )}
                >
                  <span className="w-8 shrink-0 select-none text-right text-sm leading-5 text-muted-foreground/70">
                    {index + 1}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 whitespace-pre-wrap break-words leading-5",
                      LOG_LEVEL_CLASS[line.level],
                    )}
                    title={line.timestamp ?? undefined}
                  >
                    {line.text}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {view === "status" && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b px-4 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">{t.journal.statusTitle}</p>
              <HostingBadge status={hostingState?.status} t={t} />
            </div>
          </div>
          {history.isLoading && !history.data ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t.journal.loading}
            </p>
          ) : (history.data?.samples.length ?? 0) === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t.journal.statusEmpty}
            </p>
          ) : (
            <div className="space-y-4 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-2xl font-bold leading-none tabular-nums">{uptimeLabel}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t.journal.statusUptime}</p>
                </div>
                <SlidingTabs
                  size="sm"
                  items={rangeTabs}
                  value={range}
                  onChange={setRange}
                  ariaLabel={t.journal.statusUptime}
                />
              </div>
              <div
                role="img"
                aria-label={t.journal.statusChartLabel}
                className="flex h-16 items-end gap-px"
              >
                {uptime.buckets.map((bucket) => (
                  <div
                    key={bucket.start}
                    title={`${bucketLabel(bucket.start, range, locale)} · ${levelLabel(bucket.level, t)}`}
                    className={cn(
                      "flex-1 rounded-sm",
                      LEVEL_CLASS[bucket.level],
                      bucket.level === "unknown" ? "h-1/3" : "h-full",
                    )}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{range === "24h" ? t.journal.statusRange24h : t.journal.statusRange7d}</span>
                <span className="flex flex-wrap items-center gap-2">
                  {(["up", "degraded", "down", "unknown"] as const).map((level) => (
                    <span key={level} className="flex items-center gap-1">
                      <span className={cn("h-2 w-2 rounded-full", LEVEL_CLASS[level])} />
                      {levelLabel(level, t)}
                    </span>
                  ))}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {view === "errors" && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b px-4 py-2.5">
            <p className="text-sm font-semibold">{t.journal.errorsTitle}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{t.journal.errorsHint}</p>
          </div>
          {errorItems.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t.journal.errorsEmpty}
            </p>
          ) : (
            errorItems.map((item) => (
              <div key={item.key} className="border-b px-4 py-3 last:border-b-0">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.title}</span>
                  </p>
                  {item.ts != null && Number.isFinite(item.ts) && (
                    <time className="shrink-0 text-sm text-muted-foreground">
                      {formatTime(item.ts, locale)}
                    </time>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words font-mono text-sm leading-relaxed">
                  {item.detail}
                </p>
                {item.actor && (
                  <p className="mt-1 truncate text-sm text-muted-foreground">{item.actor}</p>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone?: "error" }) {
  return (
    <div className="rounded-lg border bg-secondary/30 px-2 py-2">
      <p
        className={cn(
          "text-base font-bold leading-none tabular-nums",
          tone === "error" && value > 0 && "text-red-600 dark:text-red-500",
        )}
      >
        {value}
      </p>
      <p className="mt-1 truncate text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function HostingBadge({
  status,
  t,
}: {
  status: "stopped" | "starting" | "running" | "error" | undefined;
  t: Translation;
}) {
  const label =
    status === "running"
      ? t.editor.hosting.statusRunning
      : status === "starting"
        ? t.editor.hosting.statusStarting
        : status === "error"
          ? t.editor.hosting.statusError
          : t.editor.hosting.statusStopped;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-semibold",
        status === "running" && "bg-green-500/15 text-green-600 dark:text-green-400",
        status === "starting" && "bg-amber-500/15 text-amber-600 dark:text-amber-400",
        status === "error" && "bg-red-500/15 text-red-600 dark:text-red-400",
        (!status || status === "stopped") && "bg-secondary text-muted-foreground",
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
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
      <p className="mb-1 text-sm font-semibold text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        items.map((item) => (
          <p key={item.label} className="flex items-baseline justify-between gap-2 py-0.5 text-sm">
            <span className="truncate">{item.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">{item.count}</span>
          </p>
        ))
      )}
    </div>
  );
}

function EventRow({ row, t, locale }: { row: Row; t: Translation; locale: string }) {
  const [expanded, setExpanded] = useState(false);
  const view = row.audit ? auditView(row.audit, t) : simView(row.sim!, t);
  const time = formatTime(row.ts, locale);
  const longDetail = !!view.detail && view.detail.length > 140;
  return (
    <div className="flex gap-2.5 border-b px-4 py-2.5 last:border-b-0">
      <span className={cn("mt-0.5 shrink-0", view.toneClass || "text-muted-foreground")}>
        {view.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className={cn("truncate text-sm font-medium", view.toneClass)}>{view.title}</p>
          <time className="shrink-0 text-sm text-muted-foreground">{time}</time>
        </div>
        {view.detail && (
          <p
            className={cn(
              "mt-0.5 whitespace-pre-wrap break-words text-sm text-muted-foreground",
              longDetail && !expanded && "line-clamp-2",
            )}
          >
            {view.detail}
          </p>
        )}
        {longDetail && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            {expanded ? t.journal.collapse : t.journal.expand}
            <ChevronDown className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")} />
          </button>
        )}
        {view.actor && <p className="mt-1 truncate text-sm text-muted-foreground">{view.actor}</p>}
      </div>
    </div>
  );
}

function formatTime(ts: number, locale: string): string {
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

function bucketLabel(start: number, range: UptimeRange, locale: string): string {
  const date = new Date(start);
  return range === "24h"
    ? date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

function levelLabel(level: UptimeLevel, t: Translation): string {
  switch (level) {
    case "up":
      return t.journal.statusUp;
    case "degraded":
      return t.journal.statusDegraded;
    case "down":
      return t.journal.statusDown;
    default:
      return t.journal.statusUnknown;
  }
}

function dayLabel(ts: number, locale: string, t: Translation): string {
  const date = new Date(ts);
  const today = new Date();
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return t.journal.today;
  if (diffDays === 1) return t.journal.yesterday;
  return date.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "long" });
}

function auditView(record: BotAuditRecord, t: Translation) {
  const base = { toneClass: "", actor: record.actor_name || record.actor_email || t.journal.guest };
  switch (record.action) {
    case "bot_renamed":
      return {
        ...base,
        icon: <Pencil className="h-4 w-4" />,
        title: t.journal.actionRenamed,
        detail: record.subject,
      };
    case "flow_updated":
      return {
        ...base,
        icon: <History className="h-4 w-4" />,
        title: t.journal.actionFlowUpdated,
        detail: flowSummary(record.meta, t),
      };
    case "collaborator_invited":
      return {
        ...base,
        icon: <UserPlus className="h-4 w-4" />,
        title: t.journal.actionInvited,
        detail: record.subject,
      };
    case "invite_cancelled":
      return {
        ...base,
        icon: <UserMinus className="h-4 w-4" />,
        title: t.journal.actionInviteCancelled,
        detail: record.subject,
      };
    case "collaborator_removed":
      return {
        ...base,
        icon: <UserMinus className="h-4 w-4" />,
        title: t.journal.actionCollaboratorRemoved,
        detail: record.subject,
      };
    case "invite_accepted":
      return {
        ...base,
        icon: <UserCheck className="h-4 w-4" />,
        title: t.journal.actionInviteAccepted,
        detail: record.subject,
      };
    case "secret_saved":
      return {
        ...base,
        icon: <KeyRound className="h-4 w-4" />,
        title: t.journal.actionSecretSaved,
        detail: record.subject,
      };
    case "secret_deleted":
      return {
        ...base,
        icon: <KeyRound className="h-4 w-4" />,
        title: t.journal.actionSecretDeleted,
        detail: record.subject,
      };
    case "simulation_run":
      return {
        ...base,
        icon: <Play className="h-4 w-4" />,
        title: t.journal.commandRun,
        detail: record.subject,
      };
    default:
      return {
        ...base,
        icon: <Info className="h-4 w-4" />,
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
        icon: <Play className="h-4 w-4" />,
        title: command ?? t.journal.commandRun,
        detail: t.journal.commandRun,
        actor,
        toneClass: "",
      };
    case "block":
      return {
        icon: <Boxes className="h-4 w-4" />,
        title: blockLabel(event.blockType, t),
        detail: command ?? t.journal.init,
        actor: "",
        toneClass: "",
      };
    case "user":
      return {
        icon: <MessageSquare className="h-4 w-4" />,
        title: t.journal.userMessage,
        detail: event.text,
        actor,
        toneClass: "",
      };
    case "note":
      return {
        icon:
          event.tone === "error" ? (
            <AlertTriangle className="h-4 w-4" />
          ) : (
            <Info className="h-4 w-4" />
          ),
        title: event.tone === "error" ? t.journal.error : t.journal.note,
        detail: event.text,
        actor,
        toneClass: tone,
      };
    case "init":
      return {
        icon: <Settings2 className="h-4 w-4" />,
        title: t.journal.init,
        detail: blockLabel(event.blockType, t),
        actor: "",
        toneClass: "",
      };
    case "reset":
      return {
        icon: <RotateCcw className="h-4 w-4" />,
        title: t.journal.reset,
        detail: "",
        actor: "",
        toneClass: "",
      };
    default:
      return {
        icon: <Info className="h-4 w-4" />,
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
