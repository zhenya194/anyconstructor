import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, Mail, MailOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  clearMails,
  deleteMail,
  listMails,
  markAllMailsRead,
  markMailRead,
  type Mail as MailItem,
} from "@/lib/mail";
import { localizeServerError, useTranslation } from "@/lib/i18n";

export function MailButton() {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const mails = useQuery({
    queryKey: ["mails"],
    queryFn: () => listMails(),
    refetchInterval: 30_000,
  });

  const list = mails.data ?? [];
  const unread = list.filter((m) => !m.read).length;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["mails"] });
  }

  const toggleRead = useMutation({
    mutationFn: (input: { id: string; read: boolean }) => markMailRead({ data: input }),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteMail({ data: { id } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const markAll = useMutation({
    mutationFn: () => markAllMailsRead(),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const clearAll = useMutation({
    mutationFn: () => clearMails(),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function formatDate(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(locale, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function inviteToken(mail: MailItem): string | null {
    if (mail.kind !== "invite") return null;
    const meta = mail.meta as { token?: unknown } | null;
    return typeof meta?.token === "string" && meta.token ? meta.token : null;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.mail.title}
        title={t.mail.title}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
      >
        <Mail className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 sm:w-96 overflow-hidden rounded-2xl border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="font-semibold">{t.mail.title}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => markAll.mutate()}
                disabled={list.length === 0 || unread === 0 || markAll.isPending}
                title={t.mail.markAllRead}
                aria-label={t.mail.markAllRead}
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-secondary disabled:opacity-40"
              >
                <CheckCheck className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(t.mail.confirmClear)) clearAll.mutate();
                }}
                disabled={list.length === 0 || clearAll.isPending}
                title={t.mail.clearAll}
                aria-label={t.mail.clearAll}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive hover:bg-secondary disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {list.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                {t.mail.empty}
              </div>
            ) : (
              list.map((mail) => {
                const token = inviteToken(mail);
                return (
                  <div
                    key={mail.id}
                    className={`border-b px-4 py-3 last:border-b-0 ${
                      mail.read ? "" : "bg-primary/5"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className={`truncate text-sm ${mail.read ? "" : "font-semibold"}`}>
                          {mail.subject}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {formatDate(mail.created_at)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleRead.mutate({ id: mail.id, read: !mail.read })}
                          title={mail.read ? t.mail.markUnread : t.mail.markRead}
                          aria-label={mail.read ? t.mail.markUnread : t.mail.markRead}
                          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-secondary"
                        >
                          {mail.read ? (
                            <Mail className="h-4 w-4" />
                          ) : (
                            <MailOpen className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => remove.mutate(mail.id)}
                          title={t.mail.delete}
                          aria-label={t.mail.delete}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-destructive hover:bg-secondary"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm text-foreground/90">
                      {mail.body}
                    </p>
                    {token && (
                      <a
                        href={`/invite/${encodeURIComponent(token)}`}
                        className="mt-2 inline-flex items-center rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                      >
                        {t.mail.join}
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
