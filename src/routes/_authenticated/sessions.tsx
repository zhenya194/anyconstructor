import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { LogOut, Monitor, ShieldCheck, Trash2 } from "lucide-react";
import {
  listSessions,
  revokeSession,
  signOut,
  signOutEverywhere,
  type SessionInfo,
} from "@/lib/auth";
import { parseUserAgent } from "@/lib/ua";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { MarketplaceLink } from "@/components/MarketplaceLink";

export const Route = createFileRoute("/_authenticated/sessions")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SessionsPage,
});

/** A session counts as online when it was active during the last 5 minutes. */
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function SessionsPage() {
  const { user } = Route.useRouteContext();
  const { t, locale } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [signingOutAll, setSigningOutAll] = useState(false);

  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: () => listSessions(),
  });

  function formatDate(iso: string | null): string {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  }

  function isOnline(s: SessionInfo): boolean {
    if (s.current) return true;
    if (!s.last_seen) return false;
    const seen = Date.parse(s.last_seen);
    return Number.isFinite(seen) && Date.now() - seen < ONLINE_WINDOW_MS;
  }

  function deviceLabel(s: SessionInfo): string {
    const { browser, os } = parseUserAgent(s.user_agent);
    if (!browser && !os) return t.sessions.unknownDevice;
    return [browser ?? t.sessions.unknownBrowser, os].filter(Boolean).join(" · ");
  }

  async function endSession(s: SessionInfo) {
    setBusyId(s.id);
    try {
      await revokeSession({ data: { id: s.id } });
      toast.success(t.sessions.revoked);
      if (s.current) {
        qc.clear();
        navigate({ to: "/auth", replace: true });
        return;
      }
      await qc.invalidateQueries({ queryKey: ["sessions"] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function endAllSessions() {
    if (!window.confirm(t.sessions.signOutEverywhereConfirm)) return;
    setSigningOutAll(true);
    try {
      await signOutEverywhere();
      toast.success(t.sessions.signedOutEverywhere);
      qc.clear();
      navigate({ to: "/auth", replace: true });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSigningOutAll(false);
    }
  }

  async function signOutCurrent() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  const list = sessions.data ?? [];
  const onlineCount = list.filter(isOnline).length;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link to="/account" className="text-sm text-muted-foreground hover:text-foreground">
            ← {t.account.accountSettings}
          </Link>
          <div className="flex items-center gap-4">
            <MarketplaceLink className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary" />
            <MailButton />
            <ThemeToggle />
            <button
              onClick={signOutCurrent}
              className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold hover:bg-muted"
            >
              {t.account.signOut}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-bold">{t.sessions.title}</h1>
        <p className="mt-2 text-muted-foreground">{t.sessions.subtitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">{user.email}</p>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
            </span>
            {t.sessions.online}: {onlineCount} / {list.length}
          </span>
          <button
            onClick={endAllSessions}
            disabled={signingOutAll || list.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            {t.sessions.signOutEverywhere}
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {sessions.isLoading && <p className="text-muted-foreground">{t.sessions.loading}</p>}
          {!sessions.isLoading && list.length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              {t.sessions.empty}
            </div>
          )}
          {list.map((s) => {
            const online = isOnline(s);
            return (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"
              >
                <div className="flex items-start gap-4">
                  <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary">
                    <Monitor className="h-5 w-5 text-muted-foreground" />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${
                        online ? "bg-green-500" : "bg-muted-foreground/40"
                      }`}
                      title={online ? t.sessions.online : t.sessions.offline}
                    />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{deviceLabel(s)}</span>
                      {s.current && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                          <ShieldCheck className="h-3 w-3" />
                          {t.sessions.current}
                        </span>
                      )}
                      <span
                        className={`text-xs font-medium ${online ? "text-green-600 dark:text-green-500" : "text-muted-foreground"}`}
                      >
                        {online ? t.sessions.online : t.sessions.offline}
                      </span>
                    </div>
                    <dl className="mt-1.5 grid gap-x-6 gap-y-0.5 text-xs text-muted-foreground sm:grid-cols-2">
                      <div className="flex gap-1">
                        <dt>{t.sessions.ip}:</dt>
                        <dd>{s.ip || "—"}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>{t.sessions.signedInAt}:</dt>
                        <dd>{formatDate(s.created_at)}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>{t.sessions.lastSeen}:</dt>
                        <dd>{formatDate(s.last_seen)}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
                <button
                  onClick={() => endSession(s)}
                  disabled={busyId === s.id}
                  className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm text-muted-foreground hover:bg-secondary hover:text-destructive disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {t.sessions.revoke}
                </button>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
