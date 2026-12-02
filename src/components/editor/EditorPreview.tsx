import { useTranslation } from "@/lib/i18n";
import type { Flow } from "@/lib/flow";
import { PreviewBlock } from "./PreviewBlock";

/** Right sidebar: live preview of the selected command and the bot's init blocks. */
export function EditorPreview({
  flow,
  previewId,
  onSelect,
  botName,
}: {
  flow: Flow;
  previewId: string | undefined;
  onSelect: (id: string) => void;
  botName: string;
}) {
  const { t } = useTranslation();
  const preview = flow.commands.find((c) => c.id === previewId) ?? flow.commands[0];
  const commandNames = Object.fromEntries(flow.commands.map((c) => [c.id, c.name.trim()]));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {t.editor.preview}
      </p>
      {flow.init.length > 0 && (
        <div className="mt-3 space-y-2 rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
            {t.editor.initializationLabel}
          </p>
          {flow.init.map((b) => (
            <PreviewBlock key={b.id} b={b} commandNames={commandNames} />
          ))}
        </div>
      )}
      <div className="mt-3 rounded-2xl border bg-card p-4">
        <div className="flex items-center gap-3 border-b pb-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
            {botName[0]?.toUpperCase()}
          </div>
          <div>
            <p className="text-sm font-semibold">{botName}</p>
            <p className="text-xs text-muted-foreground">{t.editor.botLabel}</p>
          </div>
        </div>
        <div className="min-h-48 space-y-2 py-4 text-sm">
          {!preview && <p className="text-center text-muted-foreground">{t.editor.noCommands}</p>}
          {preview && (
            <>
              <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
                {preview.trigger === "command"
                  ? `/${preview.name || "…"}`
                  : preview.trigger === "callback"
                    ? `⚡${preview.name || "…"}`
                    : preview.trigger === "payment"
                      ? `⭐ ${t.editor.triggers.payment}`
                      : preview.name || "…"}
              </p>
              {preview.blocks.map((b) => (
                <PreviewBlock key={b.id} b={b} commandNames={commandNames} />
              ))}
            </>
          )}
        </div>
      </div>
      {flow.commands.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {flow.commands.map((c) => (
            <button
              key={c.id}
              onClick={() => onSelect(c.id)}
              className={`rounded-full border px-3 py-1 text-xs ${preview?.id === c.id ? "border-primary text-primary" : "text-muted-foreground"}`}
            >
              {c.trigger === "command"
                ? `/${c.name || "…"}`
                : c.trigger === "callback"
                  ? `⚡${c.name || "…"}`
                  : c.trigger === "payment"
                    ? `⭐ ${t.editor.triggers.payment}`
                    : `«${c.name || "…"}»`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
