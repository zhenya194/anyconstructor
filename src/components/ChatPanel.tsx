import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  deleteChatMessage,
  listChatMessages,
  listChatPartners,
  sendChatMessage,
  type ChatKind,
  type ChatMessageView,
} from "@/lib/chat";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { subscribeRealtime } from "@/lib/realtime/client";
import { SlidingTabs } from "@/components/SlidingTabs";

type Props = {
  botId: string;
  /** Gate polling/queries so hidden-but-mounted panes stay quiet. */
  active: boolean;
};

const TABS: ChatKind[] = ["team", "note", "direct"];

export function ChatPanel({ botId, active }: Props) {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [tab, setTab] = useState<ChatKind>("team");
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [live, setLive] = useState(false);
  // Id of the signed-in user, learned from the stream's `hello` frame; used to
  // mark pushed messages as "mine" without waiting for a refetch.
  const myIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isDirect = tab === "direct";
  const conversationOpen = !isDirect || partnerId !== null;

  const partners = useQuery({
    queryKey: ["chat-partners", botId],
    queryFn: () => listChatPartners({ data: { botId } }),
    enabled: active,
  });

  const messages = useQuery({
    queryKey: ["chat-messages", botId, tab, isDirect ? partnerId : null],
    queryFn: () =>
      listChatMessages({
        data: { botId, kind: tab, recipientId: isDirect ? (partnerId ?? undefined) : undefined },
      }),
    enabled: active && conversationOpen,
    // Messages arrive over the realtime stream; this slow refetch is only a
    // safety net for a dropped stream (EventSource reconnects on its own).
    refetchInterval: active ? 120_000 : false,
  });

  const list = messages.data ?? [];
  const partnerList = partners.data ?? [];
  const activePartner = partnerList.find((p) => p.id === partnerId) ?? null;

  // Keep the view pinned to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, tab, partnerId, active]);

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["chat-messages", botId] });
  }

  // Chats are pushed by the server room: append the message to the open
  // conversation immediately instead of polling every few seconds.
  useEffect(() => {
    if (!active) {
      setLive(false);
      return;
    }
    return subscribeRealtime(botId, (event) => {
      if (event.type === "hello") {
        myIdRef.current = event.self.userId;
        setLive(true);
        return;
      }
      if (event.type === "chat-delete") {
        invalidate();
        return;
      }
      if (event.type !== "chat") return;
      const m = event.message;
      const belongs =
        m.kind === tab &&
        (tab !== "direct" || m.author_id === partnerId || m.recipient_id === partnerId);
      if (!belongs) {
        // A message in another conversation: refresh lists/unread state lazily.
        invalidate();
        return;
      }
      qc.setQueryData<ChatMessageView[]>(
        ["chat-messages", botId, tab, tab === "direct" ? partnerId : null],
        (prev) => {
          const list = prev ?? [];
          if (list.some((x) => x.id === m.id)) return list;
          return [...list, { ...m, mine: m.author_id === myIdRef.current }];
        },
      );
    });
    // `invalidate` is stable (closes over qc/botId), so the stream is not reopened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, botId, tab, partnerId, qc]);

  const remove = useMutation({
    mutationFn: (id: string) => deleteChatMessage({ data: { id } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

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
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (send.isPending) return;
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b px-3 py-2">
        <SlidingTabs
          className="w-full"
          size="sm"
          stretch
          items={TABS.map((value) => ({ id: value, label: tabLabel[value] }))}
          value={tab}
          onChange={setTab}
          ariaLabel={t.chat.title}
        />
      </div>

      {isDirect && !partnerId ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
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
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-secondary"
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
            <span
              className="ml-auto flex shrink-0 items-center gap-1.5"
              title={t.realtime.live}
              aria-label={t.realtime.live}
              role="img"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  live ? "bg-emerald-500" : "bg-muted-foreground/40"
                }`}
              />
            </span>
          </div>

          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {messages.isLoading ? (
              <div className="py-6 text-center text-sm text-muted-foreground">…</div>
            ) : list.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">{t.chat.empty}</div>
            ) : (
              <div className="flex flex-col gap-2">
                {list.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.mine ? "items-end" : "items-start"}`}
                  >
                    {!m.mine && tab !== "note" && (
                      <span className="mb-0.5 px-1 text-xs font-medium text-muted-foreground">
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
                    <span className="mt-0.5 flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
                      {formatTime(m.created_at)}
                      {m.mine && (
                        <button
                          type="button"
                          onClick={() => remove.mutate(m.id)}
                          title={t.chat.delete}
                          aria-label={t.chat.delete}
                          className="rounded p-0.5 text-destructive hover:bg-secondary"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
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
  );
}
