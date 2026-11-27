import { useState } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import {
  blockSupportedOn,
  initBlockSupportedOn,
  triggerSupportedOn,
  type BlockType,
  type InitBlockType,
  type Platform,
  type TriggerKind,
} from "@/lib/flow";
import { PaletteItem } from "./PaletteItem";
import { getBlockGroupLabels, getBlockMeta, getInitMeta, getTriggerMeta } from "./meta";
import { searchPalette } from "./paletteSearch";

/**
 * Left sidebar: drag sources for triggers, init blocks and command blocks.
 * Only blocks that the bot's platform can actually run are listed, so the
 * Telegram and Discord vocabularies never mix in one palette.
 */
export function EditorPalette({
  platform,
  addTrigger,
  addInit,
  addBlock,
  readOnly = false,
}: {
  platform: Platform;
  addTrigger: (trigger: TriggerKind) => void;
  addInit: (type: InitBlockType) => void;
  addBlock: (type: BlockType) => void;
  /** Viewers get a non-interactive, dimmed palette. */
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);
  const BLOCK_GROUP_LABELS = getBlockGroupLabels(t);

  const triggers = searchPalette(
    TRIGGER_META.filter((m) => triggerSupportedOn(m.trigger, platform)).map((m) => ({
      kind: "trigger" as const,
      type: m.trigger,
      label: m.label,
      icon: m.icon,
    })),
    query,
  );

  const inits = searchPalette(
    INIT_META.filter((m) => initBlockSupportedOn(m.type, platform)).map((m) => ({
      ...m,
      kind: "init" as const,
      groupLabel: t.editor.initializationLabel,
    })),
    query,
  );

  const blocks = searchPalette(
    BLOCK_META.filter((b) => blockSupportedOn(b.type, platform)).map((b) => ({
      ...b,
      kind: "block" as const,
      groupLabel: BLOCK_GROUP_LABELS[b.group],
    })),
    query,
  );

  const nothingFound = triggers.length === 0 && inits.length === 0 && blocks.length === 0;

  return (
    <aside
      className={`flex min-h-0 flex-col border-b lg:border-r lg:border-b-0${readOnly ? " pointer-events-none opacity-60" : ""}`}
    >
      <div className="shrink-0 border-b bg-background p-5 pb-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t.editor.blocksSidebar}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{t.editor.dragHint}</p>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder={t.editor.searchBlocks}
            aria-label={t.editor.searchBlocks}
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-lg border bg-background pr-9 pl-9 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t.editor.clearSearch}
              title={t.editor.clearSearch}
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-5 pt-3">
        {nothingFound ? (
          <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
            {t.editor.searchNoResults}
          </p>
        ) : (
          <>
            {triggers.map((m) => (
              <PaletteItem
                key={m.type}
                payload={
                  m.type === "command"
                    ? "new:command"
                    : m.type === "callback"
                      ? "new:callback_trigger"
                      : m.type === "payment"
                        ? "new:payment_trigger"
                        : "new:message_trigger"
                }
                icon={m.icon}
                label={m.label}
                primary
                onClick={() => addTrigger(m.type)}
              />
            ))}
            {inits.map((m) => (
              <PaletteItem
                key={m.type}
                payload={`new:${m.type}`}
                icon={m.icon}
                label={m.label}
                tone="orange"
                onClick={() => addInit(m.type)}
              />
            ))}
            {blocks.map((b) => (
              <PaletteItem
                key={b.type}
                payload={`new:${b.type}`}
                icon={b.icon}
                label={b.label}
                tone={
                  b.group === "db" || b.group === "stars"
                    ? "yellow"
                    : b.group === "dialog"
                      ? "green"
                      : undefined
                }
                onClick={() => addBlock(b.type)}
              />
            ))}
          </>
        )}
      </div>
    </aside>
  );
}
