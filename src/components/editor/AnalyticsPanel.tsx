import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, MousePointerClick, RefreshCw, TerminalSquare, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { getBotAnalytics } from "@/lib/analytics";
import {
  ANALYTICS_PERIODS,
  type BotAnalyticsDaily,
  type BotAnalyticsPeriod,
} from "@/lib/analytics-events";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

const chartConfig: ChartConfig = {
  count: { color: "var(--primary)" },
};

/**
 * «Аналитика»: period counters for the hosted bot — messages, unique users,
 * command runs and button presses, the top commands and a daily activity chart
 * for the selected period (7 / 30 / 90 days). Sandbox runs are never counted
 * (they are ephemeral browser runs; only the hosting process prints analytics
 * events).
 */
export function AnalyticsPanel({ botId, active }: { botId: string; active: boolean }) {
  const { t, locale } = useTranslation();
  const [days, setDays] = useState<BotAnalyticsPeriod>(7);
  const query = useQuery({
    queryKey: ["bot-analytics", botId, days],
    queryFn: () => getBotAnalytics({ data: { botId, days } }),
    refetchInterval: active ? 15_000 : false,
  });

  // Opening the tab should show fresh numbers even if the pane mounted long ago.
  const refetch = query.refetch;
  useEffect(() => {
    if (active) void refetch();
  }, [active, refetch]);

  const summary = query.data;
  const periodLabels: Record<BotAnalyticsPeriod, string> = {
    7: t.analytics.period7,
    30: t.analytics.period30,
    90: t.analytics.period90,
  };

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

      <div className="border-b px-4 py-3">
        <div
          role="group"
          aria-label={t.analytics.periodLabel}
          className="grid grid-cols-3 gap-1 rounded-lg border p-1"
        >
          {ANALYTICS_PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => setDays(value)}
              className={cn(
                "rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                days === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              {periodLabels[value]}
            </button>
          ))}
        </div>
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
        ) : (
          <div className="space-y-4 px-4 py-4">
            {summary.totalEvents === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-muted-foreground">{t.analytics.empty}</p>
                <p className="mt-2 text-xs text-muted-foreground">{t.analytics.emptyHint}</p>
              </div>
            ) : (
              <>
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
                  <ActivityChart
                    days={summary.daily}
                    label={t.analytics.periodTitle}
                    locale={locale}
                    todayLabel={t.journal.today}
                    yesterdayLabel={t.journal.yesterday}
                  />
                </section>
              </>
            )}

            {(summary.firstEventAt || summary.lastEventAt) && (
              <dl className="space-y-1 border-t pt-3 text-xs">
                {summary.firstEventAt && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted-foreground">{t.analytics.firstEvent}</dt>
                    <dd className="font-medium">{formatDate(summary.firstEventAt, locale)}</dd>
                  </div>
                )}
                {summary.lastEventAt && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted-foreground">{t.analytics.lastEvent}</dt>
                    <dd className="font-medium">{formatDate(summary.lastEventAt, locale)}</dd>
                  </div>
                )}
              </dl>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">{t.analytics.hint}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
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

function ActivityChart({
  days,
  label,
  locale,
  todayLabel,
  yesterdayLabel,
}: {
  days: BotAnalyticsDaily[];
  label: string;
  locale: string;
  todayLabel: string;
  yesterdayLabel: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const labelFor = (date: string) =>
    date === today
      ? todayLabel
      : date === yesterday
        ? yesterdayLabel
        : new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          });

  return (
    <ChartContainer
      config={{ count: { ...chartConfig["count"], label } }}
      className="h-40 w-full aspect-auto"
      role="img"
      aria-label={days.map((d) => `${d.date}: ${d.count}`).join(", ")}
    >
      <BarChart data={days} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          minTickGap={16}
          interval="preserveStartEnd"
          tickFormatter={labelFor}
        />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} />
        <ChartTooltip
          cursor={false}
          content={<ChartTooltipContent labelFormatter={(value) => labelFor(String(value))} />}
        />
        <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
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
