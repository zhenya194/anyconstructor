import { useTranslation } from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { X } from "lucide-react";
import {
  MAX_SELECT_OPTIONS,
  normalizeHexColor,
  normalizeUserId,
  normalizeVariableName,
  type EmbedBlock,
  type SelectMenuBlock,
  type SetRoleBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";

export function EmbedEditor({ b, upd, cid }: BlockEditorProps<EmbedBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Заголовок</p>
        <input
          value={b.title}
          placeholder="Заголовок embed-сообщения"
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "embed") x.title = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Описание</p>
        <textarea
          value={b.description}
          rows={3}
          placeholder="Текст embed (можно использовать {переменные})"
          className={`${field} resize-y`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "embed") x.description = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Цвет полоски (HEX)</p>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={b.color || "#5865f2"}
            onChange={(e) =>
              upd((x) => {
                if (x.type === "embed") x.color = normalizeHexColor(e.target.value);
              })
            }
            className="h-9 w-10 cursor-pointer rounded border bg-transparent p-0.5"
          />
          <input
            value={b.color}
            placeholder="#5865f2"
            className={field}
            onChange={(e) =>
              upd((x) => {
                if (x.type === "embed") x.color = normalizeHexColor(e.target.value);
              })
            }
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Карточка с цветной полосой сбоку. Доступно только в Discord.
      </p>
    </div>
  );
}

export function SelectMenuEditor({ b, upd, cid }: BlockEditorProps<SelectMenuBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Текст над списком</p>
        <textarea
          value={b.text}
          rows={2}
          placeholder="Текст над списком (можно использовать {переменные})"
          className={`${field} resize-y`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "select_menu") x.text = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Подсказка в закрытом списке</p>
        <input
          value={b.placeholder}
          placeholder="Выберите вариант"
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "select_menu") x.placeholder = e.target.value;
            })
          }
        />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">
          Варианты (до {MAX_SELECT_OPTIONS})
        </p>
        {b.options.map((opt, i) => (
          <div key={i} className="flex items-center gap-1">
            <input
              value={opt}
              placeholder={`Вариант ${i + 1}`}
              className="w-full bg-transparent px-2 py-1.5 text-sm outline-none rounded-lg border focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "select_menu") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > 1 && (
              <IconBtn
                label="Убрать вариант"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "select_menu") x.options.splice(i, 1);
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            )}
          </div>
        ))}
        {b.options.length < MAX_SELECT_OPTIONS && (
          <button
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type === "select_menu") x.options.push(`Вариант ${x.options.length + 1}`);
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            + Вариант
          </button>
        )}
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">Переменная для выбора</p>
        <input
          value={b.variable}
          placeholder="например, choice"
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "select_menu") x.variable = normalizeVariableName(e.target.value);
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Выпадающий список под сообщением (select menu). Выбранный вариант сохранится в переменную
        {b.variable ? ` «${b.variable}»` : ""}. Доступно только в Discord.
      </p>
    </div>
  );
}

export function SetRoleEditor({ b, upd, cid }: BlockEditorProps<SetRoleBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Действие</p>
        <Select
          value={b.action}
          onValueChange={(v) =>
            upd((x) => {
              if (x.type === "set_role" && (v === "give" || v === "remove")) {
                x.action = v;
              }
            })
          }
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="give">Выдать роль</SelectItem>
            <SelectItem value="remove">Забрать роль</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">ID роли (Snowflake)</p>
        <input
          value={b.roleId}
          placeholder="ID роли, напр. 123456789012345678"
          inputMode="numeric"
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "set_role") x.roleId = normalizeUserId(e.target.value);
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Выдаёт или забирает роль у пользователя. Бот должен иметь право «Управление ролями» (Manage
        Roles), а его роль на сервере должна быть выше выдаваемой.
      </p>
    </div>
  );
}
