import { useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { useEditor } from "../EditorContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, X } from "lucide-react";
import {
  MAX_KB_ROW_BUTTONS,
  MAX_KB_ROWS,
  MAX_MEDIA_UPLOAD_BYTES,
  MEDIA_KINDS,
  MEDIA_SOURCE_KINDS,
  MEDIA_UPLOAD_LIMITS,
  normalizeBroadcastColumn,
  normalizeDbName,
  normalizeMessageSchedule,
  type MediaAttachment,
  type MediaKind,
  type MediaSourceKind,
  type MessageBlock,
  type ButtonsBlock,
  type ReplyKeyboardBlock,
  type RemoveKeyboardBlock,
  type InlineButtonKind,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";
import { Clock, ImagePlus, Upload, X as CloseIcon } from "lucide-react";

/** Human-readable cap for a media kind, e.g. «1 MB» / «200 MB» / «512 KB». */
function mediaLimitLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

type UploadedMedia = { id: string; name: string; size: number; mime: string };

/**
 * Media attachment control shared by the message and edit-message editors:
 * kind + source (URL / Telegram file_id / uploaded file). The upload posts to
 * the bot media endpoint; the client-side size check mirrors the server cap.
 */
export function MediaEditor({
  media,
  updMedia,
  removeMedia,
}: {
  media: MediaAttachment | undefined;
  updMedia: (fn: (m: MediaAttachment) => void) => void;
  removeMedia: () => void;
}) {
  const { t } = useTranslation();
  const { bot } = useEditor();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!media) {
    return (
      <button
        type="button"
        onClick={() =>
          updMedia((m) => {
            m.kind = "photo";
            m.source = "url";
            m.url = "";
            m.fileId = "";
            m.file = "";
            m.name = "";
          })
        }
        className="flex items-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
      >
        <ImagePlus className="h-4 w-4" /> {t.blocks.media.attach}
      </button>
    );
  }
  const limit = MEDIA_UPLOAD_LIMITS[media.kind] ?? MAX_MEDIA_UPLOAD_BYTES;
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    if (f.size === 0) {
      setError(t.errors.mediaEmpty);
      return;
    }
    if (f.size > limit) {
      setError(t.errors.mediaTooLarge(f.size, limit));
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", f);
      form.append("kind", media.kind);
      const res = await fetch(`/api/bots/${bot.id}/media`, { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as
        UploadedMedia | { error?: string } | null;
      if (!res.ok || !data || !("id" in data)) {
        const code = data && "error" in data ? data.error : undefined;
        setError(code ? t.errors.mediaNotFound : t.errors.mediaEmpty);
        return;
      }
      updMedia((m) => {
        m.file = data.id;
        m.name = data.name;
      });
    } catch {
      setError(t.errors.mediaNotFound);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-w-0 space-y-2 rounded-lg border bg-card p-2">
      <div className="flex min-w-0 items-center gap-1">
        <ImagePlus className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {t.blocks.media.kind}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Select
            value={media.kind}
            onValueChange={(v) =>
              updMedia((m) => {
                m.kind = v as MediaKind;
              })
            }
          >
            <SelectTrigger className="w-28 shrink-0 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MEDIA_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {t.blocks.media.kinds[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <IconBtn label={t.blocks.media.remove} onClick={removeMedia}>
            <CloseIcon className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </div>
      <Select
        value={media.source}
        onValueChange={(v) =>
          updMedia((m) => {
            m.source = v as MediaSourceKind;
          })
        }
      >
        <SelectTrigger className="w-full text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MEDIA_SOURCE_KINDS.map((s) => (
            <SelectItem key={s} value={s}>
              {s === "url"
                ? t.blocks.media.sourceUrl
                : s === "file_id"
                  ? t.blocks.media.sourceFileId
                  : t.blocks.media.sourceFile}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {media.source === "url" && (
        <input
          value={media.url}
          placeholder={t.blocks.media.urlPlaceholder}
          className={field}
          onChange={(e) =>
            updMedia((m) => {
              m.url = e.target.value;
            })
          }
        />
      )}
      {media.source === "file_id" && (
        <input
          value={media.fileId}
          placeholder={t.blocks.media.fileIdPlaceholder}
          className={field}
          onChange={(e) =>
            updMedia((m) => {
              m.fileId = e.target.value;
            })
          }
        />
      )}
      {media.source === "file" && (
        <div className="space-y-1">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />{" "}
              {busy ? t.blocks.media.uploading : t.blocks.media.chooseFile}
            </button>
            {media.file && (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {t.blocks.media.fileAttached}: {media.name || media.file}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t.blocks.media.limitHint(mediaLimitLabel(limit))}
          </p>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

export function MessageEditor({ b, upd }: BlockEditorProps<MessageBlock>) {
  const { t } = useTranslation();
  const updMedia = (fn: (m: MediaAttachment) => void) =>
    upd((x) => {
      if (x.type === "message") {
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
        placeholder={t.blocks.message.textPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "message") x.text = e.target.value;
          })
        }
      />
      <MediaEditor
        media={b.media}
        updMedia={updMedia}
        removeMedia={() =>
          upd((x) => {
            if (x.type === "message") delete x.media;
          })
        }
      />
      <div className="min-w-0 space-y-2 rounded-lg border bg-card p-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {t.blocks.message.recipientsLabel}
          </span>
          <div className="ml-auto min-w-0 max-w-full">
            <Select
              value={b.recipients === "all" ? "all" : "current"}
              onValueChange={(v) =>
                upd((x) => {
                  if (x.type !== "message") return;
                  if (v === "all") {
                    x.recipients = "all";
                    x.broadcastTable = x.broadcastTable ?? "";
                    x.broadcastColumn = x.broadcastColumn ?? "";
                  } else {
                    delete x.recipients;
                    delete x.broadcastTable;
                    delete x.broadcastColumn;
                  }
                })
              }
            >
              <SelectTrigger className="w-44 max-w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="current">{t.blocks.message.recipientsCurrent}</SelectItem>
                <SelectItem value="all">{t.blocks.message.recipientsAll}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {b.recipients === "all" && (
          <>
            <div className="flex min-w-0 gap-2">
              <input
                value={b.broadcastTable ?? ""}
                placeholder={t.blocks.message.broadcastTablePlaceholder}
                className={`${field} text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "message") x.broadcastTable = normalizeDbName(e.target.value);
                  })
                }
              />
              <input
                value={b.broadcastColumn ?? ""}
                placeholder={t.blocks.message.broadcastColumnPlaceholder}
                className={`${field} text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "message")
                      x.broadcastColumn = normalizeBroadcastColumn(e.target.value);
                  })
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">{t.blocks.message.broadcastHint}</p>
          </>
        )}
      </div>
      <div className="min-w-0 space-y-2 rounded-lg border bg-card p-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {t.blocks.message.scheduleLabel}
          </span>
          <div className="ml-auto min-w-0 max-w-full">
            <Select
              value={b.schedule?.kind ?? "none"}
              onValueChange={(v) =>
                upd((x) => {
                  if (x.type !== "message") return;
                  if (v === "none") {
                    delete x.schedule;
                    return;
                  }
                  const prev = x.schedule;
                  if (v === "daily")
                    x.schedule = normalizeMessageSchedule({
                      kind: "daily",
                      time: prev && prev.kind !== "interval" ? prev.time : "09:00",
                    }) ?? { kind: "daily", time: "09:00" };
                  else if (v === "weekly")
                    x.schedule = normalizeMessageSchedule({
                      kind: "weekly",
                      weekday: prev && prev.kind === "weekly" ? prev.weekday : 0,
                      time: prev && prev.kind !== "interval" ? prev.time : "09:00",
                    }) ?? { kind: "weekly", weekday: 0, time: "09:00" };
                  else
                    x.schedule = normalizeMessageSchedule({
                      kind: "interval",
                      everyMinutes: prev && prev.kind === "interval" ? prev.everyMinutes : 60,
                    }) ?? { kind: "interval", everyMinutes: 60 };
                })
              }
            >
              <SelectTrigger className="w-40 max-w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t.blocks.message.scheduleNone}</SelectItem>
                <SelectItem value="daily">{t.blocks.message.scheduleDaily}</SelectItem>
                <SelectItem value="weekly">{t.blocks.message.scheduleWeekly}</SelectItem>
                <SelectItem value="interval">{t.blocks.message.scheduleInterval}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {b.schedule && b.schedule.kind !== "interval" && (
          <div className="flex flex-wrap items-center gap-2">
            {b.schedule.kind === "weekly" && (
              <>
                <span className="text-xs text-muted-foreground">
                  {t.blocks.message.scheduleWeekdayLabel}
                </span>
                <Select
                  value={String(b.schedule.weekday)}
                  onValueChange={(v) =>
                    upd((x) => {
                      if (x.type === "message" && x.schedule?.kind === "weekly")
                        x.schedule = {
                          kind: "weekly",
                          weekday: Number(v),
                          time: x.schedule.time,
                        };
                    })
                  }
                >
                  <SelectTrigger className="w-40 max-w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {t.blocks.message.weekdays.map((name, i) => (
                      <SelectItem key={i} value={String(i)}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
            <span className="text-xs text-muted-foreground">
              {t.blocks.message.scheduleTimeLabel}
            </span>
            <input
              type="time"
              value={b.schedule.time}
              className="rounded-lg border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type !== "message" || !x.schedule || x.schedule.kind === "interval") return;
                  const next =
                    normalizeMessageSchedule({ ...x.schedule, time: e.target.value }) ?? x.schedule;
                  x.schedule = next;
                })
              }
            />
          </div>
        )}
        {b.schedule?.kind === "interval" && (
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={10080}
              value={b.schedule.everyMinutes}
              className="w-24 rounded-lg border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type !== "message" || x.schedule?.kind !== "interval") return;
                  x.schedule =
                    normalizeMessageSchedule({
                      kind: "interval",
                      everyMinutes: Number(e.target.value),
                    }) ?? x.schedule;
                })
              }
            />
            <span className="text-xs text-muted-foreground">
              {t.blocks.message.scheduleEveryMinutesLabel}
            </span>
          </div>
        )}
        {b.schedule && (
          <p className="text-xs text-muted-foreground">{t.blocks.message.scheduleHint}</p>
        )}
      </div>
    </div>
  );
}

export function ButtonsEditor({ b, upd }: BlockEditorProps<ButtonsBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder={t.blocks.message.aboveButtonsPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "buttons") x.text = e.target.value;
          })
        }
      />
      <div className="space-y-2">
        {b.buttons.map((btn, i) => (
          <div key={i} className="min-w-0 space-y-1 rounded-lg border bg-card p-2">
            <div className="flex min-w-0 items-center gap-1">
              <input
                value={btn.label}
                placeholder={t.blocks.message.buttonTextPlaceholder}
                className="w-full min-w-0 bg-transparent px-2 py-1.5 text-sm outline-none"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons[i]!.label = e.target.value;
                  })
                }
              />
              <IconBtn
                label={t.blocks.message.removeButton}
                onClick={() =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons.splice(i, 1);
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
            <div className="flex min-w-0 items-center gap-1">
              <Select
                value={btn.kind}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons[i]!.kind = v as InlineButtonKind;
                  })
                }
              >
                <SelectTrigger className="w-28 shrink-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="callback">{t.blocks.message.inlineButtonKind}</SelectItem>
                  <SelectItem value="url">{t.blocks.message.linkButtonKind}</SelectItem>
                </SelectContent>
              </Select>
              <input
                value={btn.value}
                placeholder={btn.kind === "url" ? "https://…" : "callback_data"}
                className={`${field} text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons[i]!.value = e.target.value;
                  })
                }
              />
            </div>
          </div>
        ))}
        {b.buttons.length < 8 && (
          <button
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "buttons")
                  x.buttons.push({
                    label: t.blocks.message.newButtonLabel(x.buttons.length + 1),
                    kind: "callback",
                    value: "",
                  });
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            {t.blocks.message.addButton}
          </button>
        )}
      </div>
    </div>
  );
}

export function ReplyKeyboardEditor({ b, upd }: BlockEditorProps<ReplyKeyboardBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder={t.blocks.message.replyWithKeyboardPlaceholder}
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "reply_keyboard") x.text = e.target.value;
          })
        }
      />
      <div className="space-y-2">
        {b.rows.map((row, ri) => (
          <div key={ri} className="rounded-lg border bg-card p-2">
            <div className="flex flex-wrap items-center gap-1">
              {row.map((label, bi) => (
                <div
                  key={bi}
                  className="flex items-center rounded-md border bg-background pr-1 focus-within:border-primary"
                >
                  <input
                    value={label}
                    placeholder={t.blocks.message.newButtonLabel(bi + 1)}
                    className="w-24 bg-transparent px-2 py-1.5 text-xs outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "reply_keyboard") x.rows[ri]![bi] = e.target.value;
                      })
                    }
                  />
                  <IconBtn
                    label={t.blocks.message.removeButton}
                    onClick={() =>
                      upd((x) => {
                        if (x.type === "reply_keyboard") x.rows[ri]!.splice(bi, 1);
                      })
                    }
                  >
                    <X className="h-3 w-3" />
                  </IconBtn>
                </div>
              ))}
              {row.length < MAX_KB_ROW_BUTTONS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reply_keyboard")
                        x.rows[ri]!.push(t.blocks.message.newButtonLabel(x.rows[ri]!.length + 1));
                    })
                  }
                  className="rounded-md border border-dashed px-2 py-1 text-xs text-primary"
                >
                  {t.blocks.message.addButton}
                </button>
              )}
              {b.rows.length > 1 && (
                <IconBtn
                  label={t.blocks.message.removeRow}
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.rows.splice(ri, 1);
                    })
                  }
                >
                  <Trash2 className="h-3 w-3" />
                </IconBtn>
              )}
            </div>
          </div>
        ))}
        {b.rows.length < MAX_KB_ROWS && (
          <button
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "reply_keyboard") x.rows.push([t.blocks.message.newButtonLabel(1)]);
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            {t.blocks.message.addRow}
          </button>
        )}
      </div>
      <input
        value={b.placeholder}
        placeholder={t.blocks.message.placeholderInputPlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "reply_keyboard") x.placeholder = e.target.value;
          })
        }
      />
      <div className="flex flex-wrap gap-4 text-xs">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={b.resize}
            className="accent-primary"
            onChange={(e) =>
              upd((x) => {
                if (x.type === "reply_keyboard") x.resize = e.target.checked;
              })
            }
          />
          {t.blocks.message.resize}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={b.oneTime}
            className="accent-primary"
            onChange={(e) =>
              upd((x) => {
                if (x.type === "reply_keyboard") x.oneTime = e.target.checked;
              })
            }
          />
          {t.blocks.message.oneTime}
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {t.blocks.message.replyHint(MAX_KB_ROW_BUTTONS)}
      </p>
    </div>
  );
}

export function RemoveKeyboardEditor({ b, upd }: BlockEditorProps<RemoveKeyboardBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.text}
        placeholder={t.blocks.message.removeKeyboardPlaceholder}
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "remove_keyboard") x.text = e.target.value;
          })
        }
      />
      <p className="text-xs text-muted-foreground">{t.blocks.message.removeKeyboardHint}</p>
    </div>
  );
}
