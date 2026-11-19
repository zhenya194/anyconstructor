import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { listAiMessages, sendAiMessage } from "@/lib/ai";
import type { Flow } from "@/lib/flow";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Props = {
  botId: string;
  /** Gate polling/queries so hidden-but-mounted panes stay quiet. */
  active: boolean;
  /** Applies the server-persisted flow to the editor (one undo step, not dirty). */
  onApplyFlow: (flow: Flow) => void;
  /** Saves pending editor changes so the AI starts from the latest state. */
  flushPendingChanges: () => Promise<void>;
};

export function AiPanel({ botId, active, onApplyFlow, flushPendingChanges }: Props) {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const messages = useQuery({
    queryKey: ["ai-messages", botId],
    queryFn: () => listAiMessages({ data: { botId } }),
    enabled: active,
  });

  const list = messages.data ?? [];

  // Keep the view pinned to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, active]);

  const send = useMutation({
    mutationFn: async (text: string) => {
      // Make sure the AI sees (and builds upon) what is on screen, not an older save.
      await flushPendingChanges();
      return sendAiMessage({ data: { botId, message: text } });
    },
    onSuccess: (data) => {
      setBody("");
      qc.invalidateQueries({ queryKey: ["ai-messages", botId] });
      if (data.appliedOps > 0) {
        onApplyFlow(data.flow);
        toast.success(t.ai.appliedOps(data.appliedOps));
      }
      if (data.skippedOps > 0) toast.info(t.ai.skippedOps(data.skippedOps));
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t.ai.hint}</span>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {messages.isLoading ? (
          <div className="py-6 text-center text-sm text-muted-foreground">…</div>
        ) : list.length === 0 ? (
          <div className="py-6 text-center text-sm leading-relaxed text-muted-foreground">
            {t.ai.empty}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {list.map((m) => {
              const mine = m.role === "user";
              return (
                <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                      mine
                        ? "rounded-br-md bg-primary text-primary-foreground"
                        : "rounded-bl-md bg-secondary",
                    )}
                  >
                    {m.content}
                  </div>
                  <span className="mt-0.5 px-1 text-[10px] text-muted-foreground">
                    {formatTime(m.created_at)}
                  </span>
                </div>
              );
            })}
            {send.isPending && (
              <div className="flex items-center gap-2 self-start rounded-2xl rounded-bl-md bg-secondary px-3 py-2 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t.ai.thinking}
              </div>
            )}
          </div>
        )}
      </div>

      <form onSubmit={submit} className="flex items-center gap-2 border-t px-3 py-3">
        <input
          type="text"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t.ai.placeholder}
          maxLength={4000}
          className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={send.isPending || !body.trim()}
          aria-label={t.ai.send}
          title={t.ai.send}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
