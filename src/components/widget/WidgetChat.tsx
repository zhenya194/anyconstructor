import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { RotateCcw, SendHorizontal } from "lucide-react";
import { FeedRow, TypingDots } from "@/components/chat/ChatFeed";
import { useTranslation } from "@/lib/i18n";
import { widgetCopy } from "@/lib/i18n/widget-copy";
import type { Flow, Platform } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";

/**
 * Embeds the project's flow as a compact chat window. It runs the same
 * client-side simulator as the editor sandbox, but hides simulator notes and
 * never calls editor-only services (journal, secret proxy, tester picker).
 */
export function WidgetChat({
  botId,
  name,
  platform,
  flow,
}: {
  botId: string;
  name: string;
  platform: Platform;
  flow: Flow;
}) {
  const { t, locale } = useTranslation();
  const copy = widgetCopy(locale);
  const engineRef = useRef<{
    engine: FlowSimulator;
    botId: string;
    platform: Platform;
    locale: string;
  } | null>(null);
  if (
    !engineRef.current ||
    engineRef.current.botId !== botId ||
    engineRef.current.platform !== platform ||
    engineRef.current.locale !== locale
  ) {
    engineRef.current = {
      botId,
      platform,
      locale,
      engine: new FlowSimulator(platform, { messages: t.simulator }),
    };
  }
  const engine = engineRef.current.engine;
  const flowRef = useRef(flow);
  flowRef.current = flow;

  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [input, setInput] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    engine.restart(flowRef.current);
  }, [engine]);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snap.feed.length, snap.typing]);

  const send = useCallback(
    (text: string) => {
      void engine.sendText(flowRef.current, text);
    },
    [engine],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    send(text);
  };

  const feed = snap.feed.filter((item) => item.kind !== "note");
  const triggers = flow.commands
    .filter((c) => c.trigger !== "callback" && c.name.trim().length > 0)
    .map((c) => ({
      id: c.id,
      label: c.trigger === "command" ? `/${c.name.trim()}` : c.name.trim(),
      send: c.trigger === "command" ? `/${c.name.trim()}` : c.name.trim(),
    }));

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
          {name[0]?.toUpperCase() ?? "?"}
        </div>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</p>
        <button
          type="button"
          onClick={() => engine.restart(flowRef.current)}
          title={copy.restart}
          aria-label={copy.restart}
          className="rounded-lg border p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </header>

      <div
        ref={feedRef}
        aria-live="polite"
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3 text-sm"
      >
        {flow.commands.length === 0 && (
          <p className="py-8 text-center text-muted-foreground">{t.editor.noCommands}</p>
        )}
        {feed.map((item) => (
          <FeedRow
            key={item.id}
            item={item}
            onPressButton={(i) => void engine.pressInline(flowRef.current, item.id, i)}
            onVote={(i) => engine.votePoll(item.id, i)}
            onPickSelect={(i) => engine.pressSelect(item.id, i)}
            botId={botId}
            publicMedia
          />
        ))}
        {snap.typing && <TypingDots />}
      </div>

      {snap.replyKeyboard && (
        <div className="space-y-1 border-t bg-secondary/40 p-2">
          {snap.replyKeyboard.rows.map((row, ri) => (
            <div key={ri} className="flex gap-1">
              {row.map((label, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => send(label)}
                  className="flex-1 truncate rounded-lg bg-background px-2 py-1.5 text-sm shadow-sm hover:bg-accent"
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
          {snap.replyKeyboard.placeholder && (
            <p className="px-1 text-sm text-muted-foreground">{snap.replyKeyboard.placeholder}</p>
          )}
        </div>
      )}

      {triggers.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto border-t px-3 py-2">
          {triggers.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => send(tr.send)}
              className="shrink-0 rounded-full border px-2.5 py-1 text-sm text-muted-foreground hover:border-primary hover:text-primary"
            >
              {tr.label}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="flex items-center gap-2 border-t p-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={copy.placeholder}
          aria-label={copy.placeholder}
          className="min-w-0 flex-1 rounded-full border bg-background px-4 py-2 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={!input.trim()}
          aria-label={copy.send}
          className="rounded-full bg-primary p-2 text-primary-foreground disabled:opacity-40"
        >
          <SendHorizontal className="h-4 w-4" />
        </button>
      </form>

      <footer className="border-t px-4 py-2 text-center text-xs">
        <a
          href="/"
          target="_top"
          rel="noopener noreferrer"
          className="text-muted-foreground transition-colors hover:text-foreground"
        >
          {copy.badge}
        </a>
      </footer>
    </div>
  );
}
