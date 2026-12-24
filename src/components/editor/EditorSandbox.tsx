import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { ChevronDown, RotateCcw, SendHorizontal, ShieldCheck, Variable } from "lucide-react";
import { cn } from "@/lib/utils";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import type { Flow, Platform } from "@/lib/flow";
import { FeedRow, TypingDots } from "@/components/chat/ChatFeed";
import { FlowSimulator } from "@/lib/simulator/engine";
import { logSimulationRun } from "@/lib/audit-api";
import { recordJournalEvent } from "@/lib/simulator/journal";
import { testBotHttpRequest } from "@/lib/secrets";

/**
 * «Песочница»: actually runs the flow in the browser — commands, variables, FSM steps,
 * in-memory DB, real HTTP requests — while never starting the real bot.
 */
export function EditorSandbox({
  flow,
  platform,
  botId,
}: {
  flow: Flow;
  platform: Platform;
  botId: string;
}) {
  const { t, locale } = useTranslation();
  const engineRef = useRef<{ engine: FlowSimulator; botId: string; locale: string } | null>(null);
  if (
    !engineRef.current ||
    engineRef.current.engine.platform !== platform ||
    engineRef.current.botId !== botId ||
    engineRef.current.locale !== locale
  ) {
    engineRef.current = {
      botId,
      locale,
      engine: new FlowSimulator(platform, {
        onEvent: (event) => {
          recordJournalEvent(botId, event);
          if (event.kind === "command" && event.command) {
            const name = event.command.name.trim();
            const label =
              event.command.trigger === "command"
                ? `/${name || "-"}`
                : event.command.trigger === "callback"
                  ? `⚡${name || "-"}`
                  : name || "-";
            // Stored in the project journal; a network hiccup must not break the sandbox.
            void Promise.resolve()
              .then(() => logSimulationRun({ data: { botId, command: label } }))
              .catch(() => {});
          }
        },
        messages: t.simulator,
        httpProxy: (req) =>
          testBotHttpRequest({ data: { botId, ...req } }).catch((err: unknown) => ({
            status: 0,
            ok: false,
            body: "",
            error: localizeServerError(err, t),
          })),
      }),
    };
  }
  const engine = engineRef.current.engine;
  // Latest flow for actions; the sandbox never mutates it.
  const flowRef = useRef(flow);
  flowRef.current = flow;

  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [input, setInput] = useState("");
  const [tester, setTester] = useState<string>("");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);

  // (Re)start the simulated bot whenever the platform changes or on mount.
  useEffect(() => {
    engine.restart(flowRef.current);
  }, [engine]);

  useEffect(() => {
    engine.testerId = tester === "" ? null : tester;
  }, [engine, tester]);

  // Keep the newest message in view.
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

  const admins = flow.init
    .flatMap((b) => (b.type === "admin" ? b.admins : []))
    .filter((a) => a.userId.trim().length > 0);

  const triggers = flow.commands
    .filter((c) => c.trigger !== "callback" && c.name.trim().length > 0)
    .map((c) => ({
      id: c.id,
      label: c.trigger === "command" ? `/${c.name.trim()}` : c.name.trim(),
      send: c.trigger === "command" ? `/${c.name.trim()}` : c.name.trim(),
    }));

  const vars = Object.entries(snap.vars);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Tester identity + restart */}
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <select
          value={tester}
          onChange={(e) => setTester(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-sm outline-none focus:border-primary"
          aria-label={t.editor.sandbox.tester}
        >
          <option value="">{t.editor.sandbox.testerUser}</option>
          {admins.map((a) => (
            <option key={a.userId} value={a.userId}>
              ID {a.userId}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => engine.restart(flowRef.current)}
          title={t.editor.sandbox.restart}
          aria-label={t.editor.sandbox.restart}
          className="rounded-lg border p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {/* Chat feed */}
      <div ref={feedRef} className="min-h-40 flex-1 space-y-2 overflow-y-auto px-4 py-3 text-sm">
        {snap.feed.map((item) => (
          <FeedRow
            key={item.id}
            item={item}
            onPressButton={(i) => void engine.pressInline(flowRef.current, item.id, i)}
            onVote={(i) => engine.votePoll(item.id, i)}
            onPickSelect={(i) => engine.pressSelect(item.id, i)}
            botId={botId}
          />
        ))}
        {snap.typing && <TypingDots />}
      </div>

      {/* Reply keyboard */}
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

      {/* State inspector: vars + FSM step, like USER_VARS / USER_STEPS in the generated bot */}
      <div className="border-t">
        <button
          type="button"
          onClick={() => setInspectorOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-1.5 text-sm font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
        >
          <span className="flex items-center gap-1.5">
            <Variable className="h-3.5 w-3.5" />
            {t.editor.sandbox.stateTitle}
            {vars.length > 0 && (
              <span className="rounded-full bg-secondary px-1.5 text-sm">{vars.length}</span>
            )}
          </span>
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", inspectorOpen && "rotate-180")}
          />
        </button>
        {inspectorOpen && (
          <div className="max-h-32 overflow-y-auto px-4 pb-2 font-mono text-sm">
            {snap.step && (
              <p className="text-muted-foreground">
                <span className="text-foreground">{t.editor.sandbox.stepLabel}:</span> {snap.step}
              </p>
            )}
            {vars.length === 0 && !snap.step ? (
              <p className="text-muted-foreground">{t.editor.sandbox.varsEmpty}</p>
            ) : (
              vars.map(([k, v]) => (
                <p key={k} className="truncate">
                  <span className="text-primary">{k}</span> = {v}
                </p>
              ))
            )}
          </div>
        )}
      </div>

      {/* Command chips */}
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

      {/* Input */}
      <form onSubmit={submit} className="flex items-center gap-2 border-t p-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.editor.sandbox.placeholder}
          className="min-w-0 flex-1 rounded-full border bg-background px-4 py-2 text-sm outline-none focus:border-primary"
          aria-label={t.editor.sandbox.placeholder}
        />
        <button
          type="submit"
          disabled={!input.trim()}
          className="rounded-full bg-primary p-2 text-primary-foreground disabled:opacity-40"
          aria-label={t.editor.sandbox.send}
        >
          <SendHorizontal className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
