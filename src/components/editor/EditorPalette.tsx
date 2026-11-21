import { useState } from "react";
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
import { getBlockMeta, getInitMeta, getTriggerMeta } from "./meta";

type FilterPlatform = "all" | Platform;

/** Left sidebar: drag sources for triggers, init blocks and command blocks. */
export function EditorPalette({
  platform,
  addTrigger,
  addInit,
  addBlock,
}: {
  platform: Platform;
  addTrigger: (trigger: TriggerKind) => void;
  addInit: (type: InitBlockType) => void;
  addBlock: (type: BlockType) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<FilterPlatform>("all");
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);

  const isTriggerVisible = (trigger: TriggerKind) => {
    if (filter === "all") return true;
    return triggerSupportedOn(trigger, filter);
  };

  const isInitVisible = (type: InitBlockType) => {
    if (filter === "all") return true;
    return initBlockSupportedOn(type, filter);
  };

  const isBlockVisible = (type: BlockType) => {
    if (filter === "all") return true;
    return blockSupportedOn(type, filter);
  };

  return (
    <aside className="min-h-0 overflow-y-auto border-b p-5 lg:border-r lg:border-b-0">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t.editor.blocksSidebar}
        </p>
        <div className="flex items-center rounded-lg border bg-muted/40 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded px-1.5 py-0.5 font-medium transition ${
              filter === "all"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Все
          </button>
          <button
            type="button"
            onClick={() => setFilter("telegram")}
            className={`rounded px-1.5 py-0.5 font-medium transition ${
              filter === "telegram"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            ТГ
          </button>
          <button
            type="button"
            onClick={() => setFilter("discord")}
            className={`rounded px-1.5 py-0.5 font-medium transition ${
              filter === "discord"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            ДС
          </button>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t.editor.dragHint}</p>
      <div className="mt-3 space-y-2">
        {TRIGGER_META.filter((t) => isTriggerVisible(t.trigger)).map((t) => (
          <PaletteItem
            key={t.trigger}
            payload={
              t.trigger === "command"
                ? "new:command"
                : t.trigger === "callback"
                  ? "new:callback_trigger"
                  : "new:message_trigger"
            }
            icon={t.icon}
            label={t.label}
            primary
            onClick={() => addTrigger(t.trigger)}
          />
        ))}
        {INIT_META.filter((m) => isInitVisible(m.type)).map((m) => (
          <PaletteItem
            key={m.type}
            payload={`new:${m.type}`}
            icon={m.icon}
            label={m.label}
            tone="orange"
            onClick={() => addInit(m.type)}
          />
        ))}
        {BLOCK_META.filter((b) => isBlockVisible(b.type)).map((b) => (
          <PaletteItem
            key={b.type}
            payload={`new:${b.type}`}
            icon={b.icon}
            label={b.label}
            tone={b.group === "db" ? "yellow" : b.group === "dialog" ? "green" : undefined}
            onClick={() => addBlock(b.type)}
          />
        ))}
      </div>
    </aside>
  );
}
