import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { listChatMessages, listChatPartners, sendChatMessage, type ChatKind } from "@/lib/chat";
import { useTranslation } from "@/lib/i18n";

type Props = {
  botId: string;
};

const TABS: ChatKind[] = ["team", "note", "direct"];

export function ChatButton({ botId }: Props) {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ChatKind>("team");
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isDirect = tab === "direct";
  const conversationOpen = !isDirect || partnerId !== null;

  const partners = useQuery({
    queryKey: ["chat-partners", botId],
    queryFn: () => listChatPartners({ data: { botId } }),
    enabled: open,
  });

  const messages = useQuery({
    queryKey: ["chat-messages", botId, tab, isDirect ? partnerId : null],
    queryFn: () =>
      listChatMessages({
        data: { botId, kind: tab, recipientId: isDirect ? (partnerId ?? undefined) : undefined },
      }),
    enabled: open && conversationOpen,
    refetchInterval: 5000,
  });

  const list = messages.data ?? [];
  const partnerList = partners.data ?? [];
  const activePartner = partnerList.find((p) => p.id === partnerId) ?? null;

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

  // Keep the view pinned to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, tab, partnerId, open]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["chat-messages", botId] });
  }

  const send = useMutation({
    mutationFn: (text: string) =>
      sendChatMessage({
        data: {
          botId,
          kind: tab,
          recipientId: isDirect ? (partnerId ?? undefined) : undefined,
          body: text,
        },
      }),
    onSuccess: () => {
      setBody("");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const value = body.trim();
    if (value) send.mutate(value);
  }

  function formatTime(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(locale, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function partnerName(p: { display_name: string | null; email: string }) {
    return p.display_name || p.email;
  }

  const tabLabel: Record<ChatKind, string> = {
    team: t.chat.teamTab,
    note: t.chat.notesTab,
    direct: t.chat.directTab,
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.chat.title}
        title={t.chat.title}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
      >
        <MessageCircle className="h-4 w-4" />
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 flex w-80 sm:w-96 flex-col overflow-hidden rounded-2xl border bg-card shadow-xl">
          <div className="border-b px-4 py-3">
            <span className="font-semibold">{t.chat.title}</span>
          </div>

          <div className="flex gap-1 border-b px-3 py-2">
            {TABS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-medium transition-colors ${
                  tab === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                {tabLabel[value]}
              </button>
            ))}
          </div>

          {isDirect && !partnerId ? (
            <div className="max-h-96 overflow-y-auto">
              <div className="border-b px-4 py-2 text-xs text-muted-foreground">
                {t.chat.pickPartner}
              </div>
              {partners.isLoading ? (
                <div className="px-4 py-6 text-center text-sm text-muted-foreground">…</div>
              ) : partnerList.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {t.chat.noPartners}
                </div>
              ) : (
                partnerList.map((p) => {
                  const name = partnerName(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPartnerId(p.id)}
                      className="flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-b-0 hover:bg-secondary"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        {name[0]?.toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{name}</div>
                        {p.display_name && (
                          <div className="truncate text-xs text-muted-foreground">{p.email}</div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
                {isDirect && activePartner && (
                  <button
                    type="button"
                    onClick={() => setPartnerId(null)}
                    aria-label={t.chat.back}
                    title={t.chat.back}
                    className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-secondary"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <span className="truncate">
                  {tab === "note"
                    ? t.chat.notesHint
                    : isDirect && activePartner
                      ? partnerName(activePartner)
                      : t.chat.teamHint}
                </span>
              </div>

              <div ref={scrollRef} className="max-h-96 min-h-40 overflow-y-auto px-4 py-3">
                {messages.isLoading ? (
                  <div className="py-6 text-center text-sm text-muted-foreground">…</div>
                ) : list.length === 0 ? (
                  <div className="py-6 text-center text-sm text-muted-foreground">
                    {t.chat.empty}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {list.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${m.mine ? "items-end" : "items-start"}`}
                      >
                        {!m.mine && tab !== "note" && (
                          <span className="mb-0.5 px-1 text-[11px] font-medium text-muted-foreground">
                            {m.author_name}
                          </span>
                        )}
                        <div
                          className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                            m.mine
                              ? "rounded-br-md bg-primary text-primary-foreground"
                              : "rounded-bl-md bg-secondary"
                          }`}
                        >
                          {m.body}
                        </div>
                        <span className="mt-0.5 px-1 text-[10px] text-muted-foreground">
                          {formatTime(m.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form onSubmit={submit} className="flex items-center gap-2 border-t px-3 py-3">
                <input
                  type="text"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={t.chat.placeholder}
                  maxLength={4000}
                  className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={send.isPending || !body.trim()}
                  aria-label={t.chat.send}
                  title={t.chat.send}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
