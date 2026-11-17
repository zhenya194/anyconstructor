import { useTranslation } from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  clampDelay,
  normalizeCommand,
  normalizeVariableName,
  REACTION_EMOJIS,
  type ReactionBlock,
  type AskBlock,
  type SetVariableBlock,
  type PinMessageBlock,
  type DeleteMessageBlock,
  type HttpRequestBlock,
  type GotoBlock,
  type DelayBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";

export function ReactionEditor({ b, upd, cid }: BlockEditorProps<ReactionBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {REACTION_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "reaction") x.emoji = e;
              })
            }
            className={`h-9 w-9 rounded-lg border text-lg leading-none ${b.emoji === e ? "border-primary bg-primary/10" : "bg-card"}`}
          >
            {e}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={b.big}
          className="accent-primary"
          onChange={(e) =>
            upd((x) => {
              if (x.type === "reaction") x.big = e.target.checked;
            })
          }
        />
        {t.blocks.reaction.big}
      </label>
      <p className="text-xs text-muted-foreground">{t.blocks.reaction.hint}</p>
    </div>
  );
}

export function AskEditor({ b, upd, cid }: BlockEditorProps<AskBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder={t.blocks.ask.questionPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "ask") x.text = e.target.value;
          })
        }
      />
      <input
        value={b.variable}
        placeholder={t.blocks.ask.variablePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "ask") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.ask.hint}</p>
    </div>
  );
}

export function SetVariableEditor({ b, upd, cid }: BlockEditorProps<SetVariableBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.variable}
        placeholder={t.blocks.setVariable.variablePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "set_variable") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <input
        value={b.value}
        placeholder={t.blocks.setVariable.valuePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "set_variable") x.value = e.target.value;
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.setVariable.hint}</p>
    </div>
  );
}

export function PinMessageEditor({ b, upd, cid }: BlockEditorProps<PinMessageBlock>) {
  const { t } = useTranslation();
  return <p className="text-xs text-muted-foreground">{t.blocks.pinMessage.hint}</p>;
}

export function DeleteMessageEditor({ b, upd, cid }: BlockEditorProps<DeleteMessageBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <Select
        value={b.target}
        onValueChange={(v) =>
          upd((x) => {
            if (x.type === "delete_message") x.target = v === "user" ? "user" : "bot_last";
          })
        }
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="bot_last">{t.blocks.deleteMessage.botLast}</SelectItem>
          <SelectItem value="user">{t.blocks.deleteMessage.user}</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{t.blocks.deleteMessage.hint}</p>
    </div>
  );
}

export function HttpRequestEditor({ b, upd, cid }: BlockEditorProps<HttpRequestBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Select
          value={b.method}
          onValueChange={(v) =>
            upd((x) => {
              if (x.type === "http_request") x.method = v === "POST" ? "POST" : "GET";
            })
          }
        >
          <SelectTrigger className="w-24">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="GET">GET</SelectItem>
            <SelectItem value="POST">POST</SelectItem>
          </SelectContent>
        </Select>
        <input
          value={b.url}
          placeholder="https://api.example.com/…"
          className={`${field} text-xs`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "http_request") x.url = e.target.value;
            })
          }
        />
      </div>
      {b.method === "POST" && (
        <textarea
          value={b.body}
          rows={2}
          placeholder={t.blocks.httpRequest.bodyPlaceholder}
          className={`${field} resize-y text-xs`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "http_request") x.body = e.target.value;
            })
          }
        />
      )}
      <input
        value={b.variable}
        placeholder={t.blocks.httpRequest.variablePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "http_request") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.httpRequest.hint}</p>
    </div>
  );
}

export function GotoEditor({ b, upd, cid }: BlockEditorProps<GotoBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
        <span className="text-muted-foreground">/</span>
        <input
          value={b.command}
          placeholder={t.blocks.goto.commandPlaceholder}
          maxLength={32}
          className="w-full bg-transparent px-1 py-2 text-sm outline-none"
          onChange={(e) =>
            upd((x) => {
              if (x.type === "goto") x.command = normalizeCommand(e.target.value);
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">{t.blocks.goto.hint}</p>
    </div>
  );
}

export function DelayEditor({ b, upd, cid }: BlockEditorProps<DelayBlock>) {
  const { t } = useTranslation();
  return (
    <label className="flex items-center gap-2 text-sm">
      {t.blocks.delay.wait}
      <input
        type="number"
        min={1}
        max={60}
        value={b.seconds}
        className="w-20 rounded-lg border bg-card px-2 py-1.5 outline-none focus:border-primary"
        onChange={(e) =>
          upd((x) => {
            if (x.type === "delay") x.seconds = clampDelay(Number(e.target.value));
          })
        }
      />
      {t.blocks.delay.unit}
    </label>
  );
}
