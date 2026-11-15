import { useTranslation } from "@/lib/i18n";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { normalizeHexColor, normalizeUserId, type EmbedBlock, type SetRoleBlock } from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";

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
