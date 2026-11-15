import { useTranslation } from "@/lib/i18n";
import {
  blockSupportedOn,
  initBlockSupportedOn,
  type BlockType,
  type InitBlockType,
  type Platform,
  type TriggerKind,
} from "@/lib/flow";
import { PaletteItem } from "./PaletteItem";
import { getBlockMeta, getInitMeta, getTriggerMeta } from "./meta";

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
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);

  return (
    <aside className="min-h-0 overflow-y-auto border-b p-5 lg:border-r lg:border-b-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t.editor.blocksSidebar}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{t.editor.dragHint}</p>
      <div className="mt-3 space-y-2">
        {TRIGGER_META.map((t) => (
          <PaletteItem
            key={t.trigger}
            payload={t.trigger === "command" ? "new:command" : "new:message_trigger"}
            icon={t.icon}
            label={t.label}
            primary
            onClick={() => addTrigger(t.trigger)}
          />
        ))}
        {INIT_META.filter((m) => initBlockSupportedOn(m.type, platform)).map((m) => (
          <PaletteItem
            key={m.type}
            payload={`new:${m.type}`}
            icon={m.icon}
            label={m.label}
            tone="orange"
            onClick={() => addInit(m.type)}
          />
        ))}
        {(() => {
          const supported = BLOCK_META.filter((b) => blockSupportedOn(b.type, platform));
          const regular = supported.filter((b) => b.group !== "dialog");
          const fsm = supported.filter((b) => b.group === "dialog");
          return (
            <>
              {regular.map((b) => (
                <PaletteItem
                  key={b.type}
                  payload={`new:${b.type}`}
                  icon={b.icon}
                  label={b.label}
                  tone={b.group === "db" ? "yellow" : undefined}
                  onClick={() => addBlock(b.type)}
                />
              ))}
              {fsm.length > 0 && (
                <>
                  <div className="border-t border-green-800/30 pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-green-800 dark:text-green-500">
                      {t.editor.fsmCategory}
                    </p>
                  </div>
                  {fsm.map((b) => (
                    <PaletteItem
                      key={b.type}
                      payload={`new:${b.type}`}
                      icon={b.icon}
                      label={b.label}
                      tone="green"
                      onClick={() => addBlock(b.type)}
                    />
                  ))}
                </>
              )}
            </>
          );
        })()}
      </div>
    </aside>
  );
}
