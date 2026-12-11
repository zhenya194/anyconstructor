import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, MousePointerClick, RefreshCw, TerminalSquare, Users } from "lucide-react";
import { getBotAnalytics } from "@/lib/analytics";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * «Аналитика»: simple all-time counters for the hosted bot — messages,
 * unique users, command runs and button presses, the top commands and a
 * 14-day activity strip. Sandbox runs are never counted (they are ephemeral
 * browser runs; only the hosting process prints analytics events).
 */
export function AnalyticsPanel({ botId, active }: { botId: string; active: boolean }) {
  const { t, locale } = useTranslation();
  const query = useQuery({
    queryKey: ["bot-analytics", botId],
    queryFn: () => getBotAnalytics({ data: { botId } }),
    refetchInterval: active ? 15_000 : false,
  });

  // Opening the tab should show fresh numbers even if the pane mounted long ago.
  const refetch = query.refetch;
  useEffect(() => {
    if (active) void refetch();
  }, [active, refetch]);

  const summary = query.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="h-4 w-4 shrink-0 text-primary" />
            {t.analytics.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{t.analytics.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void query.refetch()}
          title={t.analytics.refresh}
          aria-label={t.analytics.refresh}
          className="shrink-0 rounded-lg border p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <RefreshCw className={cn("h-4 w-4", query.isFetching && "animate-spin")} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.isLoading ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {t.analytics.loading}
          </p>
        ) : query.isError || !summary ? (
          <p className="px-4 py-8 text-center text-sm text-red-600 dark:text-red-400">
            {t.analytics.empty}
          </p>
        ) : summary.totalEvents === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{t.analytics.empty}</p>
            <p className="mt-2 text-xs text-muted-foreground">{t.analytics.emptyHint}</p>
          </div>
        ) : (
          <div className="space-y-4 px-4 py-4">
            <div className="grid grid-cols-2 gap-2">
              <Stat
                icon={<TerminalSquare className="h-3.5 w-3.5" />}
                value={summary.totalMessages}
                label={t.analytics.messages}
              />
              <Stat
                icon={<Users className="h-3.5 w-3.5" />}
                value={summary.totalUsers}
                label={t.analytics.users}
              />
              <Stat
                icon={<TerminalSquare className="h-3.5 w-3.5" />}
                value={summary.totalCommands}
                label={t.analytics.commands}
              />
              <Stat
                icon={<MousePointerClick className="h-3.5 w-3.5" />}
                value={summary.totalCallbacks}
                label={t.analytics.callbacks}
              />
            </div>

            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t.analytics.topTitle}
              </h3>
              {summary.topCommands.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t.analytics.noTop}</p>
              ) : (
                <ul className="space-y-1">
                  {summary.topCommands.map((item) => (
                    <li
                      key={`${item.kind}:${item.command}`}
                      className="flex items-baseline justify-between gap-2 text-sm"
                    >
                      <span className="min-w-0 truncate font-medium">
                        {item.command || "—"}
                        <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                          {item.kind}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{item.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t.analytics.periodTitle}
              </h3>
              <DailyBars
                days={summary.daily}
                locale={locale}
                todayLabel={t.journal.today}
                yesterdayLabel={t.journal.yesterday}
              />
            </section>

            <dl className="space-y-1 border-t pt-3 text-xs">
              {summary.firstEventAt && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{t.analytics.firstEvent}</dt>
                  <dd className="font-medium">
                    {formatDate(summary.firstEventAt, locale)}
                  </dd>
                </div>
              )}
              {summary.lastEventAt && (
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{t.analytics.lastEvent}</dt>
                  <dd className="font-medium">{formatDate(summary.lastEventAt, locale)}</dd>
                </div>
              )}
            </dl>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t.analytics.hint}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
}) {
  return (
    <div className="rounded-lg border bg-secondary/30 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-base font-bold leading-none tabular-nums">
        <span className="text-muted-foreground">{icon}</span>
        {value}
      </p>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function DailyBars({
  days,
  locale,
  todayLabel,
  yesterdayLabel,
}: {
  days: { date: string; count: number }[];
  locale: string;
  todayLabel: string;
  yesterdayLabel: string;
}) {
  const max = Math.max(1, ...days.map((day) => day.count));
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return (
    <div className="flex h-16 items-end gap-1" role="img" aria-label={days.map((d) => `${d.date}: ${d.count}`).join(", ")}>
      {days.map((day) => {
        const height = day.count === 0 ? 2 : Math.max(8, Math.round((day.count / max) * 56));
        const label =
          day.date === today
            ? todayLabel
            : day.date === yesterday
              ? yesterdayLabel
              : new Date(`${day.date}T00:00:00Z`).toLocaleDateString(locale, {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                });
        return (
          <div
            key={day.date}
            className="group relative flex min-w-0 flex-1 flex-col items-center justify-end gap-1"
            title={`${day.date} · ${day.count}`}
          >
            <div
              className={cn(
                "w-full rounded-sm",
                day.count === 0 ? "bg-secondary" : "bg-primary/80",
              )}
              style={{ height }}
            />
            <span className="w-full truncate text-center text-[9px] text-muted-foreground">
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
