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
  HTTP_PRESET_FIELDS,
  HTTP_PRESET_KINDS,
  HTTP_PRESET_SECRET_DEFAULTS,
  normalizeCommand,
  normalizeVariableName,
  REACTION_EMOJIS,
  type HttpPresetKind,
  type ReactionBlock,
  type AskBlock,
  type SetVariableBlock,
  type PinMessageBlock,
  type DeleteMessageBlock,
  type EditMessageBlock,
  type MediaAttachment,
  type HttpRequestBlock,
  type GotoBlock,
  type DelayBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { MediaEditor } from "./message";

export function ReactionEditor({ b, upd }: BlockEditorProps<ReactionBlock>) {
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

export function AskEditor({ b, upd }: BlockEditorProps<AskBlock>) {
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

export function SetVariableEditor({ b, upd }: BlockEditorProps<SetVariableBlock>) {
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

export function PinMessageEditor(_props: BlockEditorProps<PinMessageBlock>) {
  const { t } = useTranslation();
  return <p className="text-xs text-muted-foreground">{t.blocks.pinMessage.hint}</p>;
}

export function DeleteMessageEditor({ b, upd }: BlockEditorProps<DeleteMessageBlock>) {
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

export function EditMessageEditor({ b, upd }: BlockEditorProps<EditMessageBlock>) {
  const { t } = useTranslation();
  const updMedia = (fn: (m: MediaAttachment) => void) =>
    upd((x) => {
      if (x.type === "edit_message") {
        if (!x.media)
          x.media = { kind: "photo", source: "url", url: "", fileId: "", file: "", name: "" };
        fn(x.media);
      }
    });
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder={t.blocks.editMessage.textPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "edit_message") x.text = e.target.value;
          })
        }
      />
      <MediaEditor
        media={b.media}
        updMedia={updMedia}
        removeMedia={() =>
          upd((x) => {
            if (x.type === "edit_message") delete x.media;
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.editMessage.hint}</p>
    </div>
  );
}

export function HttpRequestEditor({ b, upd }: BlockEditorProps<HttpRequestBlock>) {
  const { t } = useTranslation();
  const hr = t.blocks.httpRequest;
  const fields = hr.fields as unknown as Record<string, string>;
  const preset = b.preset && HTTP_PRESET_FIELDS[b.preset] ? b.preset : undefined;
  const setField = (key: string, value: string) =>
    upd((x) => {
      if (x.type === "http_request") x.presetFields = { ...(x.presetFields ?? {}), [key]: value };
    });
  const setPreset = (v: string) =>
    upd((x) => {
      if (x.type !== "http_request") return;
      if (v === "manual") {
        delete x.preset;
        return;
      }
      const kind = v as HttpPresetKind;
      x.preset = kind;
      x.presetFields = { ...(x.presetFields ?? {}) };
      const secret = HTTP_PRESET_FIELDS[kind].find((d) => d.kind === "secret");
      if (secret && !x.presetFields[secret.key])
        x.presetFields[secret.key] = HTTP_PRESET_SECRET_DEFAULTS[kind];
      const model = HTTP_PRESET_FIELDS[kind].find((d) => d.kind === "select");
      if (model && model.defaultValue && !x.presetFields[model.key])
        x.presetFields[model.key] = model.defaultValue;
    });
  const headers = b.headers ?? [];
  const setHeader = (index: number, key: "name" | "value", value: string) =>
    upd((x) => {
      if (x.type === "http_request") {
        const list = [...(x.headers ?? [])];
        if (list[index]) list[index] = { ...list[index], [key]: value };
        x.headers = list;
      }
    });
  return (
    <div className="space-y-2">
      {!preset ? (
        <div className="flex min-w-0 items-center gap-2">
          <Select
            value={b.method}
            onValueChange={(v) =>
              upd((x) => {
                if (x.type === "http_request") x.method = v === "POST" ? "POST" : "GET";
              })
            }
          >
            <SelectTrigger className="w-24 shrink-0">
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
      ) : null}
      <label className="block text-xs text-muted-foreground">{hr.presetLabel}</label>
      <Select value={preset ?? "manual"} onValueChange={setPreset}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="manual">{hr.manual}</SelectItem>
          {HTTP_PRESET_KINDS.map((kind) => (
            <SelectItem key={kind} value={kind}>
              {hr.presets[kind].name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {preset ? (
        <>
          <p className="text-xs text-muted-foreground">{hr.presets[preset].hint}</p>
          {HTTP_PRESET_FIELDS[preset].map((def) => {
            const value = (b.presetFields ?? {})[def.key] ?? def.defaultValue ?? "";
            const placeholder = fields[def.key] ?? def.key;
            if (def.kind === "select") {
              return (
                <div key={def.key}>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {fields["model"] ?? def.key}
                  </label>
                  <Select value={value} onValueChange={(v) => setField(def.key, v)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(def.options ?? []).map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            }
            if (def.kind === "textarea") {
              return (
                <textarea
                  key={def.key}
                  value={value}
                  rows={3}
                  placeholder={placeholder}
                  className={`${field} resize-y text-xs`}
                  onChange={(e) => setField(def.key, e.target.value)}
                />
              );
            }
            return (
              <input
                key={def.key}
                value={value}
                placeholder={placeholder}
                className={`${field} text-xs`}
                onChange={(e) => setField(def.key, e.target.value)}
              />
            );
          })}
        </>
      ) : (
        <>
          {b.method === "POST" && (
            <textarea
              value={b.body}
              rows={2}
              placeholder={hr.bodyPlaceholder}
              className={`${field} resize-y text-xs`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "http_request") x.body = e.target.value;
                })
              }
            />
          )}
          <label className="block text-xs text-muted-foreground">{hr.headersLabel}</label>
          {headers.map((h, index) => (
            <div key={index} className="flex min-w-0 items-center gap-2">
              <input
                value={h.name}
                placeholder={hr.headerNamePlaceholder}
                className="w-24 min-w-0 shrink-0 rounded-lg border bg-card px-2 py-2 text-xs outline-none focus:border-primary"
                onChange={(e) => setHeader(index, "name", e.target.value)}
              />
              <input
                value={h.value}
                placeholder={hr.headerValuePlaceholder}
                className={`${field} text-xs`}
                onChange={(e) => setHeader(index, "value", e.target.value)}
              />
              <button
                type="button"
                aria-label={hr.removeHeader}
                className="shrink-0 text-muted-foreground"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "http_request")
                      x.headers = (x.headers ?? []).filter((_, i) => i !== index);
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-xs text-primary"
            onClick={() =>
              upd((x) => {
                if (x.type === "http_request")
                  x.headers = [...(x.headers ?? []), { name: "", value: "" }];
              })
            }
          >
            {hr.addHeader}
          </button>
        </>
      )}
      <input
        value={b.variable}
        placeholder={hr.variablePlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "http_request") x.variable = normalizeVariableName(e.target.value);
          })
        }
      />
      <p className="text-xs text-muted-foreground">{hr.hint}</p>
    </div>
  );
}

export function GotoEditor({ b, upd }: BlockEditorProps<GotoBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
        <span className="text-muted-foreground">/</span>
        <input
          value={b.command}
          placeholder={t.blocks.goto.commandPlaceholder}
          maxLength={32}
          className="w-full min-w-0 bg-transparent px-1 py-2 text-sm outline-none"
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

export function DelayEditor({ b, upd }: BlockEditorProps<DelayBlock>) {
  const { t } = useTranslation();
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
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
