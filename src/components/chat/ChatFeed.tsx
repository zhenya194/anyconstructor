import { Check, ChevronDown, CornerDownRight, FileText, Link2, Music, Pin } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import type { FeedItem, SimButton, SimSelect } from "@/lib/simulator/engine";

export function FeedRow({
  item,
  onPressButton,
  onVote,
  onPickSelect,
  botId,
  publicMedia = false,
}: {
  item: FeedItem;
  onPressButton: (index: number) => void;
  onVote: (index: number) => void;
  onPickSelect: (index: number) => void;
  botId: string;
  /** Read uploaded assets through the public widget endpoint instead of a session. */
  publicMedia?: boolean;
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
          "mx-auto w-fit max-w-[95%] whitespace-pre-wrap text-center text-sm leading-snug",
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
      {item.media && <MediaCard media={item.media} botId={botId} publicMedia={publicMedia} />}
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
          className="rounded-r-lg border-l-4 bg-muted/50 p-2 text-sm shadow-xs"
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
  publicMedia = false,
}: {
  media: Extract<FeedItem, { kind: "bot" }>["media"];
  botId: string;
  publicMedia?: boolean;
}) {
  const { t } = useTranslation();
  if (!media) return null;
  const src =
    media.source === "url"
      ? safeExternalUrl(media.url)
      : media.source === "file"
        ? `/api/bots/${botId}/media/${media.file}${publicMedia ? "?widget=1" : ""}`
        : null;
  const label = t.blocks.media.kinds[media.kind];
  const chip = (
    <p className="flex w-fit max-w-[85%] items-center gap-1.5 rounded-lg bg-secondary px-2 py-1.5 text-sm text-muted-foreground">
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
    "flex items-center justify-center gap-1 truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-sm text-primary hover:bg-secondary/70";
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
          className="w-full appearance-none truncate rounded-lg border bg-card px-2 py-2 pr-8 text-sm text-foreground outline-none focus:border-primary"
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
        <p className="mt-1 px-1 text-sm text-muted-foreground">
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
      <p className="text-sm font-semibold">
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
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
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

export function TypingDots() {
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
