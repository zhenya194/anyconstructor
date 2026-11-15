import { useTranslation } from "@/lib/i18n";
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
  type MessageBlock,
  type ButtonsBlock,
  type ReplyKeyboardBlock,
  type RemoveKeyboardBlock,
  type InlineButtonKind,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";

export function MessageEditor({ b, upd, cid }: BlockEditorProps<MessageBlock>) {
  const { t } = useTranslation();
  return (
    <textarea
      value={b.text}
      rows={2}
      placeholder="Текст сообщения"
      className={`${field} resize-y`}
      onChange={(e) =>
        upd((x) => {
          if (x.type === "message") x.text = e.target.value;
        })
      }
    />
  );
}

export function ButtonsEditor({ b, upd, cid }: BlockEditorProps<ButtonsBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder="Текст над кнопками"
        className={`${field} resize-y`}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "buttons") x.text = e.target.value;
          })
        }
      />
      <div className="space-y-2">
        {b.buttons.map((btn, i) => (
          <div key={i} className="space-y-1 rounded-lg border bg-card p-2">
            <div className="flex items-center gap-1">
              <input
                value={btn.label}
                placeholder="Текст кнопки"
                className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons[i]!.label = e.target.value;
                  })
                }
              />
              <IconBtn
                label="Убрать кнопку"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons.splice(i, 1);
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
            <div className="flex items-center gap-1">
              <Select
                value={btn.kind}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "buttons") x.buttons[i]!.kind = v as InlineButtonKind;
                  })
                }
              >
                <SelectTrigger className="w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="callback">Ответ боту</SelectItem>
                  <SelectItem value="url">Ссылка</SelectItem>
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
                    label: `Кнопка ${x.buttons.length + 1}`,
                    kind: "callback",
                    value: "",
                  });
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            + Кнопка
          </button>
        )}
      </div>
    </div>
  );
}

export function ReplyKeyboardEditor({ b, upd, cid }: BlockEditorProps<ReplyKeyboardBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <textarea
        value={b.text}
        rows={2}
        placeholder="Сообщение, которое придёт вместе с клавиатурой"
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
                    placeholder={`Кнопка ${bi + 1}`}
                    className="w-24 bg-transparent px-2 py-1.5 text-xs outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "reply_keyboard") x.rows[ri]![bi] = e.target.value;
                      })
                    }
                  />
                  <IconBtn
                    label="Убрать кнопку"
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
                        x.rows[ri]!.push(`Кнопка ${x.rows[ri]!.length + 1}`);
                    })
                  }
                  className="rounded-md border border-dashed px-2 py-1 text-xs text-primary"
                >
                  + Кнопка
                </button>
              )}
              {b.rows.length > 1 && (
                <IconBtn
                  label="Убрать ряд"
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
                if (x.type === "reply_keyboard") x.rows.push(["Кнопка 1"]);
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            + Ряд кнопок
          </button>
        )}
      </div>
      <input
        value={b.placeholder}
        placeholder="Подсказка в поле ввода (необязательно)"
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
          Подогнать размер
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
          Скрыть после нажатия
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Кнопки закрепляются под полем ввода (ReplyKeyboardMarkup), до {MAX_KB_ROW_BUTTONS} в ряду.
      </p>
    </div>
  );
}

export function RemoveKeyboardEditor({ b, upd, cid }: BlockEditorProps<RemoveKeyboardBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <input
        value={b.text}
        placeholder="Текст сообщения (необязательно)"
        className={field}
        onChange={(e) =>
          upd((x) => {
            if (x.type === "remove_keyboard") x.text = e.target.value;
          })
        }
      />
      <p className="text-xs text-muted-foreground">
        Скрывает закреплённую клавиатуру (ReplyKeyboardRemove).
      </p>
    </div>
  );
}
