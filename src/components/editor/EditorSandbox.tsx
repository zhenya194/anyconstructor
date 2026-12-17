import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import {
  Check,
  ChevronDown,
  FileText,
  Music,
  CornerDownRight,
  Link2,
  Pin,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  Variable,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import type { Flow, Platform } from "@/lib/flow";
import {
  FlowSimulator,
  type FeedItem,
  type SimButton,
  type SimSelect,
} from "@/lib/simulator/engine";
import { logSimulationRun } from "@/lib/audit-api";
import { recordJournalEvent } from "@/lib/simulator/journal";
import { testBotHttpRequest } from "@/lib/secrets";
import { localizeServerError } from "@/lib/i18n";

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
          className="min-w-0 flex-1 rounded-lg border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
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
                  className="flex-1 truncate rounded-lg bg-background px-2 py-1.5 text-xs shadow-sm hover:bg-accent"
                >
                  {label}
                </button>
              ))}
            </div>
          ))}
          {snap.replyKeyboard.placeholder && (
            <p className="px-1 text-[11px] text-muted-foreground">
              {snap.replyKeyboard.placeholder}
            </p>
          )}
        </div>
      )}

      {/* State inspector: vars + FSM step, like USER_VARS / USER_STEPS in the generated bot */}
      <div className="border-t">
        <button
          type="button"
          onClick={() => setInspectorOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
        >
          <span className="flex items-center gap-1.5">
            <Variable className="h-3.5 w-3.5" />
            {t.editor.sandbox.stateTitle}
            {vars.length > 0 && (
              <span className="rounded-full bg-secondary px-1.5 text-[11px]">{vars.length}</span>
            )}
          </span>
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", inspectorOpen && "rotate-180")}
          />
        </button>
        {inspectorOpen && (
          <div className="max-h-32 overflow-y-auto px-4 pb-2 font-mono text-[11px]">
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
              className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-primary"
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

function FeedRow({
  item,
  onPressButton,
  onVote,
  onPickSelect,
  botId,
}: {
  item: FeedItem;
  onPressButton: (index: number) => void;
  onVote: (index: number) => void;
  onPickSelect: (index: number) => void;
  botId: string;
}) {
  if (item.kind === "user") {
    return (
      <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
        {item.text}
      </p>
    );
  }
  if (item.kind === "note") {
    return (
      <p
        className={cn(
          "mx-auto w-fit max-w-[95%] whitespace-pre-wrap text-center text-[11px] leading-snug",
          item.tone === "ok" && "text-green-600 dark:text-green-500",
          item.tone === "warn" && "text-amber-600 dark:text-amber-500",
          item.tone === "error" && "text-red-600 dark:text-red-500",
          item.tone === "info" && "text-muted-foreground",
        )}
      >
        <CornerDownRight className="mr-1 inline h-3 w-3 align-[-1px]" />
        {item.text}
      </p>
    );
  }
  // Bot message.
  const bubble =
    "relative w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  return (
    <div className="max-w-[85%] space-y-1">
      {item.media && <MediaCard media={item.media} botId={botId} />}
      {item.text && (
        <p className={bubble}>
          {item.pinned && (
            <Pin className="absolute -right-2 -top-2 h-4 w-4 rounded-full bg-secondary p-0.5 text-foreground" />
          )}
          {item.text}
        </p>
      )}
      {item.embed && (
        <div
          className="rounded-r-lg border-l-4 bg-muted/50 p-2 text-xs shadow-xs"
          style={{ borderLeftColor: item.embed.color || "var(--color-primary)" }}
        >
          {item.embed.title && <p className="truncate font-semibold">{item.embed.title}</p>}
          {item.embed.description && (
            <p className="whitespace-pre-wrap text-muted-foreground">{item.embed.description}</p>
          )}
        </div>
      )}
      {item.poll && <PollCard poll={item.poll} onVote={onVote} />}
      {item.select && <SelectCard select={item.select} onPick={onPickSelect} />}
      {item.buttons && item.buttons.length > 0 && (
        <div className="grid grid-cols-2 gap-1">
          {item.buttons.map((btn, i) => (
            <InlineButton key={i} btn={btn} onPress={() => onPressButton(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Renders a bot message's media inside the sandbox: a real `<img>`/`<video>`
 * for URL and uploaded sources, a compact attachment chip otherwise
 * (file_id cannot be previewed without the bot token).
 */
function MediaCard({
  media,
  botId,
}: {
  media: Extract<FeedItem, { kind: "bot" }>["media"];
  botId: string;
}) {
  const { t } = useTranslation();
  if (!media) return null;
  const src =
    media.source === "url"
      ? safeExternalUrl(media.url)
      : media.source === "file"
        ? `/api/bots/${botId}/media/${media.file}`
        : null;
  const label = t.blocks.media.kinds[media.kind];
  const chip = (
    <p className="flex w-fit max-w-[85%] items-center gap-1.5 rounded-lg bg-secondary px-2 py-1.5 text-xs text-muted-foreground">
      {media.kind === "audio" ? (
        <Music className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <FileText className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="truncate">
        {label}
        {media.name ? `: ${media.name}` : ""}
      </span>
    </p>
  );
  if (!src) return chip;
  if (media.kind === "photo" || media.kind === "sticker" || media.kind === "animation") {
    return (
      <img
        src={src}
        alt={label}
        className="max-h-48 w-auto max-w-[85%] rounded-xl object-contain"
        loading="lazy"
      />
    );
  }
  if (media.kind === "video") {
    return (
      <video
        src={src}
        controls
        preload="metadata"
        className="max-h-56 w-full max-w-[85%] rounded-xl"
      />
    );
  }
  if (media.kind === "audio") {
    return (
      <div className="w-fit max-w-[85%] space-y-1">
        {chip}
        <audio src={src} controls preload="metadata" className="w-full" />
      </div>
    );
  }
  return chip;
}

/**
 * Allows only external links with a http/https/tg scheme. Flow data is untrusted
 * (shared .anyconstructor.json imports, co-author edits), so `javascript:` and friends must
 * never reach an anchor's href — render them as a plain button instead.
 */
function safeExternalUrl(value: string): string | null {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed, "https://placeholder.invalid");
  } catch {
    return null;
  }
  if (url.protocol === "http:" || url.protocol === "https:") {
    // Reject protocol-relative/relative values (they resolve against the placeholder).
    if (!/^https?:\/\//i.test(trimmed)) return null;
    return url.href;
  }
  if (url.protocol === "tg:") {
    if (!/^tg:\/\//i.test(trimmed)) return null;
    return url.href;
  }
  return null;
}

function InlineButton({ btn, onPress }: { btn: SimButton; onPress: () => void }) {
  const cls =
    "flex items-center justify-center gap-1 truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-xs text-primary hover:bg-secondary/70";
  if (btn.kind === "url") {
    const href = safeExternalUrl(btn.value);
    if (href) {
      return (
        <a href={href} target="_blank" rel="noreferrer noopener" className={cls}>
          <Link2 className="h-3 w-3 shrink-0" />
          {btn.label}
        </a>
      );
    }
    // Disallowed/invalid URL: behave like a callback button (no navigation).
    return (
      <button type="button" onClick={onPress} className={cls}>
        {btn.label}
      </button>
    );
  }
  return (
    <button type="button" onClick={onPress} className={cls}>
      {btn.label}
    </button>
  );
}

function SelectCard({ select, onPick }: { select: SimSelect; onPick: (index: number) => void }) {
  const { t } = useTranslation();
  const placeholder = select.placeholder || t.blocks.selectMenu.placeholderPlaceholder;
  return (
    <div className="w-fit min-w-48 max-w-full rounded-2xl rounded-tl-sm bg-bubble p-2">
      <div className="relative">
        <select
          value={select.picked === null ? "" : String(select.picked)}
          onChange={(e) => {
            const v = e.target.value;
            if (v !== "") onPick(Number(v));
          }}
          aria-label={placeholder}
          className="w-full appearance-none truncate rounded-lg border bg-card px-2 py-2 pr-8 text-xs text-foreground outline-none focus:border-primary"
        >
          <option value="">{placeholder}</option>
          {select.options.map((o, i) => (
            <option key={i} value={String(i)}>
              {o}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      </div>
      {select.variable && (
        <p className="mt-1 px-1 text-[11px] text-muted-foreground">
          {t.preview.selectVariableNote(select.variable)}
        </p>
      )}
    </div>
  );
}

function PollCard({
  poll,
  onVote,
}: {
  poll: NonNullable<Extract<FeedItem, { kind: "bot" }>["poll"]>;
  onVote: (index: number) => void;
}) {
  return (
    <div className="w-fit min-w-48 max-w-full space-y-1 rounded-2xl rounded-tl-sm bg-bubble p-3">
      <p className="text-xs font-semibold">
        {poll.isQuiz ? "🎯 " : "📊 "}
        {poll.question}
      </p>
      {poll.options.map((opt, i) => {
        const voted = poll.voted === i;
        const reveal = poll.isQuiz && poll.voted !== null;
        const isCorrect = reveal && i === poll.correct;
        return (
          <button
            key={i}
            type="button"
            disabled={poll.voted !== null}
            onClick={() => onVote(i)}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs",
              voted
                ? "bg-primary/15 text-foreground"
                : isCorrect
                  ? "bg-green-500/10 text-green-700 dark:text-green-400"
                  : "bg-secondary text-primary",
            )}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-primary" />
            <span className="truncate">{opt}</span>
            {voted && <Check className="ml-auto h-3 w-3 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

function TypingDots() {
  return (
    <p className="flex w-fit items-center gap-1 rounded-2xl rounded-tl-sm bg-bubble px-3 py-2">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </p>
  );
}
