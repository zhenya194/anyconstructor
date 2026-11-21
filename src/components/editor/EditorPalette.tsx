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
}: {
  platform: Platform;
  addTrigger: (trigger: TriggerKind) => void;
  addInit: (type: InitBlockType) => void;
  addBlock: (type: BlockType) => void;
}) {
  const { t } = useTranslation();
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);

  const isTriggerVisible = (trigger: TriggerKind) => triggerSupportedOn(trigger, platform);
  const isInitVisible = (type: InitBlockType) => initBlockSupportedOn(type, platform);
  const isBlockVisible = (type: BlockType) => blockSupportedOn(type, platform);

  return (
    <aside className="min-h-0 overflow-y-auto border-b p-5 lg:border-r lg:border-b-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t.editor.blocksSidebar}
      </p>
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
