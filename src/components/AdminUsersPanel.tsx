import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useState } from "react";
import { Search, ShieldBan, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import {
  getAdminUser,
  listAdminUsers,
  setUserBan,
  setUserBotQuota,
  type AdminUser,
  type AdminUserDetail,
} from "@/lib/admin";
import {
  ADMIN_USERS_PAGE_SIZE,
  DEFAULT_BOT_QUOTA,
  DEFAULT_HOSTED_BOT_QUOTA,
  MAX_BOT_QUOTA,
} from "@/lib/user-admin";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import type { UserAdminCopy } from "@/lib/i18n/user-admin-copy";

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale === "ru" ? "ru-RU" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function UserStatus({ user, copy }: { user: AdminUser; copy: UserAdminCopy }) {
  const tone = user.isAdmin
    ? "bg-primary/10 text-primary"
    : user.isBanned
      ? "bg-destructive/10 text-destructive"
      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  const label = user.isAdmin
    ? copy.statusAdmin
    : user.isBanned
      ? copy.statusBanned
      : copy.statusActive;
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${tone}`}
    >
      {label}
    </span>
  );
}

function UserDetail({
  userId,
  currentUserId,
  copy,
  defaultBotQuota,
  maxHostedBots,
}: {
  userId: string;
  currentUserId: string;
  copy: UserAdminCopy;
  defaultBotQuota: number;
  maxHostedBots: number;
}) {
  const { locale, t } = useTranslation();
  const qc = useQueryClient();
  const [quota, setQuota] = useState("");
  const [reason, setReason] = useState("");

  const detail = useQuery({
    queryKey: ["admin-user", userId],
    queryFn: () => getAdminUser({ data: { id: userId } }),
  });

  const user = detail.data;

  useEffect(() => {
    if (!user) return;
    setQuota(user.botQuota === null ? "" : String(user.botQuota));
  }, [user]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin-users"] });
    qc.invalidateQueries({ queryKey: ["admin-user", userId] });
  };

  const ban = useMutation({
    mutationFn: (banned: boolean) =>
      setUserBan({ data: { id: userId, banned, reason: reason.trim() || null } }),
    onSuccess: (_result, banned) => {
      toast.success(banned ? copy.bannedToast : copy.unbannedToast);
      setReason("");
      invalidate();
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  const saveQuota = useMutation({
    mutationFn: (next: number | null) => setUserBotQuota({ data: { id: userId, quota: next } }),
    onSuccess: () => {
      toast.success(copy.quotaSaved);
      invalidate();
    },
    onError: (err) => toast.error(localizeServerError(err, t)),
  });

  function submitQuota() {
    const trimmed = quota.trim();
    const next = trimmed === "" ? null : Number(trimmed);
    if (next !== null && (!Number.isInteger(next) || next < 0 || next > MAX_BOT_QUOTA)) {
      toast.error(t.errors.invalidBotQuota);
      return;
    }
    saveQuota.mutate(next);
  }

  if (detail.isLoading) {
    return <p className="mt-4 text-sm text-muted-foreground">{copy.loading}</p>;
  }
  if (!user) {
    return <p className="mt-4 text-sm text-muted-foreground">{copy.noMatches}</p>;
  }

  const effectiveQuota = user.botQuota ?? defaultBotQuota;
  const isSelf = user.id === currentUserId;

  return (
    <div className="mt-4 rounded-2xl border bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold">{user.displayName || user.email}</h3>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <UserStatus user={user} copy={copy} />
            <span>
              {copy.created}: {formatDate(user.createdAt, locale)}
            </span>
          </div>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
          {copy.quotaNow(effectiveQuota)}
        </span>
      </div>

      <p className="mt-3 text-sm text-muted-foreground">{copy.detailHint}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span>{copy.ownedBots(user.ownedBots)}</span>
        <span>{copy.sharedBots(user.sharedBots)}</span>
        <span>{copy.templates(user.templates)}</span>
        <span>{copy.hostedLimit(maxHostedBots)}</span>
      </div>

      <div className="mt-4 overflow-x-auto">
        {user.bots.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.noBots}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">{copy.bot}</th>
                <th className="py-2 pr-3">{copy.platform}</th>
                <th className="py-2 pr-3">{copy.botCreated}</th>
                <th className="py-2">{copy.hosting}</th>
              </tr>
            </thead>
            <tbody>
              {user.bots.map((bot) => (
                <tr key={bot.id} className="border-t">
                  <td className="py-2 pr-3 font-medium">{bot.name}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{bot.platform}</td>
                  <td className="py-2 pr-3 text-muted-foreground">
                    {formatDate(bot.createdAt, locale)}
                  </td>
                  <td className="py-2">{bot.hostingStatus ?? copy.notHosted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-5 grid gap-4 border-t pt-4 lg:grid-cols-2">
        <section>
          <h4 className="font-semibold">{copy.quotaTitle}</h4>
          <p className="mt-1 text-sm text-muted-foreground">{copy.quotaHint(defaultBotQuota)}</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="block text-sm">
              <span className="text-muted-foreground">{copy.quotaLabel}</span>
              <input
                type="number"
                min={0}
                max={MAX_BOT_QUOTA}
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                placeholder={copy.quotaPlaceholder(defaultBotQuota)}
                className="mt-1 w-40 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>
            <button
              type="button"
              onClick={submitQuota}
              disabled={saveQuota.isPending}
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {copy.saveQuota}
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{copy.quotaDefault(defaultBotQuota)}</p>
        </section>

        <section>
          <h4 className="font-semibold">{copy.banTitle}</h4>
          <p className="mt-1 text-sm text-muted-foreground">{copy.banHint}</p>

          {user.isAdmin ? (
            <p className="mt-3 rounded-lg bg-secondary p-3 text-sm text-muted-foreground">
              {copy.adminProtected}
            </p>
          ) : isSelf ? (
            <p className="mt-3 rounded-lg bg-secondary p-3 text-sm text-muted-foreground">
              {copy.self}
            </p>
          ) : user.isBanned ? (
            <div className="mt-3 space-y-2">
              {user.banReason && (
                <p className="text-sm">
                  <span className="font-medium">{copy.banReason}: </span>
                  {user.banReason}
                </p>
              )}
              {user.bannedAt && (
                <p className="text-xs text-muted-foreground">
                  {copy.bannedAt(formatDate(user.bannedAt, locale))}
                </p>
              )}
              <button
                type="button"
                onClick={() => ban.mutate(false)}
                disabled={ban.isPending}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {copy.unbanAction}
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={copy.banReasonPlaceholder}
                rows={2}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => ban.mutate(true)}
                disabled={ban.isPending}
                className="inline-flex items-center gap-1 rounded-full border border-destructive/40 px-4 py-2 text-sm font-semibold text-destructive hover:bg-secondary disabled:opacity-50"
              >
                <ShieldBan className="h-4 w-4" />
                {copy.banAction}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function AdminUsersPanel({
  currentUserId,
  copy,
}: {
  currentUserId: string;
  copy: UserAdminCopy;
}) {
  const { locale } = useTranslation();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);

  const users = useQuery({
    queryKey: ["admin-users", deferredSearch, page],
    queryFn: () => listAdminUsers({ data: { search: deferredSearch, page } }),
  });

  const data = users.data;
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / ADMIN_USERS_PAGE_SIZE));
  const list = data?.users ?? [];

  return (
    <section className="mt-8 rounded-2xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{copy.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{copy.hint}</p>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold">
          {copy.total(total)}
        </span>
      </div>

      <label className="mt-4 flex items-center gap-2 rounded-full border bg-background px-3 py-2">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          placeholder={copy.searchPlaceholder}
          className="w-full bg-transparent text-sm outline-none"
        />
        {search && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setPage(0);
            }}
            aria-label={copy.close}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </label>

      {users.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">{copy.loading}</p>
      ) : list.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {search.trim() ? copy.noMatches : copy.empty}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">{copy.user}</th>
                <th className="py-2 pr-3">{copy.created}</th>
                <th className="py-2 pr-3">{copy.bots}</th>
                <th className="py-2 pr-3">{copy.hosted}</th>
                <th className="py-2 pr-3">{copy.quota}</th>
                <th className="py-2 pr-3">{copy.status}</th>
                <th className="py-2">{copy.actions}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((user) => (
                <tr key={user.id} className="border-t align-top">
                  <td className="py-2 pr-3">
                    <span className="block font-medium">{user.displayName || "—"}</span>
                    <span className="block text-xs text-muted-foreground">{user.email}</span>
                  </td>
                  <td className="py-2 pr-3 text-muted-foreground">
                    {formatDate(user.createdAt, locale)}
                  </td>
                  <td className="py-2 pr-3">{user.ownedBots}</td>
                  <td className="py-2 pr-3">{user.hostedBots}</td>
                  <td className="py-2 pr-3">
                    {user.botQuota ?? data?.defaultBotQuota ?? DEFAULT_BOT_QUOTA}
                  </td>
                  <td className="py-2 pr-3">
                    <UserStatus user={user} copy={copy} />
                  </td>
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(selectedId === user.id ? null : user.id)}
                      className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold hover:bg-muted"
                    >
                      {selectedId === user.id ? copy.close : copy.open}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedId && (
        <UserDetail
          key={selectedId}
          userId={selectedId}
          currentUserId={currentUserId}
          copy={copy}
          defaultBotQuota={data?.defaultBotQuota ?? DEFAULT_BOT_QUOTA}
          maxHostedBots={data?.maxHostedBots ?? DEFAULT_HOSTED_BOT_QUOTA}
        />
      )}

      {pageCount > 1 && (
        <div className="mt-4 flex items-center justify-between gap-2 text-sm">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded-full bg-secondary px-3 py-1 font-semibold disabled:opacity-40"
          >
            {copy.previous}
          </button>
          <span className="text-muted-foreground">{copy.page(page + 1, pageCount)}</span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            disabled={page >= pageCount - 1}
            className="rounded-full bg-secondary px-3 py-1 font-semibold disabled:opacity-40"
          >
            {copy.next}
          </button>
        </div>
      )}
    </section>
  );
}
