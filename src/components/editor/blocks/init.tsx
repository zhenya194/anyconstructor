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
  DB_COLUMN_TYPES,
  MAX_DB_COLUMNS,
  MAX_DB_TABLES,
  normalizeDbName,
  type CommandsMenuBlock,
  type DbInitBlock,
  type DbColumnType,
} from "@/lib/flow";
import { useEditor } from "../EditorContext";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";

export function CommandsMenuEditor({ b, upd, cid }: BlockEditorProps<CommandsMenuBlock>) {
  const { flow } = useEditor();
  const { t } = useTranslation();
  const slash = flow.commands.filter((c) => c.trigger === "command");
  const chip = (on: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs transition ${
      on
        ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
        : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
    }`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() =>
            upd((x) => {
              if (x.type === "commands_menu") x.all = true;
            })
          }
          className={chip(b.all)}
        >
          Все команды
        </button>
        {slash.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() =>
              upd((x) => {
                if (x.type !== "commands_menu") return;
                x.all = false;
                x.commands = x.commands.includes(c.name)
                  ? x.commands.filter((n) => n !== c.name)
                  : [...x.commands, c.name];
              })
            }
            className={chip(!b.all && b.commands.includes(c.name))}
          >
            /{c.name || "…"}
          </button>
        ))}
      </div>
      {slash.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Сначала добавьте команды — они появятся в этом списке.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {b.all
          ? "В меню Telegram будут показаны все команды."
          : "В меню Telegram будут показаны только выбранные команды."}{" "}
        Описание команды берётся из её поля «Описание».
      </p>
    </div>
  );
}

export function DbInitEditor({ b, upd, cid }: BlockEditorProps<DbInitBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      {b.tables.map((t, ti) => (
        <div
          key={ti}
          className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/[0.06] p-2"
        >
          <div className="flex items-center gap-1">
            <input
              value={t.name}
              placeholder="Имя таблицы, напр. users"
              className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "db_init") x.tables[ti]!.name = normalizeDbName(e.target.value);
                })
              }
            />
            <IconBtn
              label="Убрать таблицу"
              onClick={() =>
                upd((x) => {
                  if (x.type === "db_init") x.tables.splice(ti, 1);
                })
              }
            >
              <X className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
          {t.columns.map((c, ci) => (
            <div key={ci} className="flex items-center gap-1">
              <input
                value={c.name}
                placeholder="Столбец"
                className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "db_init")
                      x.tables[ti]!.columns[ci]!.name = normalizeDbName(e.target.value);
                  })
                }
              />
              <Select
                value={c.type}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "db_init" && (DB_COLUMN_TYPES as readonly string[]).includes(v))
                      x.tables[ti]!.columns[ci]!.type = v as DbColumnType;
                  })
                }
              >
                <SelectTrigger className="w-24 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="text">Текст</SelectItem>
                  <SelectItem value="integer">Число</SelectItem>
                  <SelectItem value="real">Дробное</SelectItem>
                </SelectContent>
              </Select>
              <IconBtn
                label="Убрать столбец"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "db_init") x.tables[ti]!.columns.splice(ci, 1);
                  })
                }
              >
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
          ))}
          {t.columns.length < MAX_DB_COLUMNS && (
            <button
              type="button"
              onClick={() =>
                upd((x) => {
                  if (x.type === "db_init") x.tables[ti]!.columns.push({ name: "", type: "text" });
                })
              }
              className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1 text-xs text-orange-600 dark:text-orange-400"
            >
              + Столбец
            </button>
          )}
        </div>
      ))}
      {b.tables.length < MAX_DB_TABLES && (
        <button
          type="button"
          onClick={() =>
            upd((x) => {
              if (x.type === "db_init")
                x.tables.push({ name: "", columns: [{ name: "", type: "text" }] });
            })
          }
          className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 dark:text-orange-400"
        >
          + Таблица
        </button>
      )}
      <p className="text-xs text-muted-foreground">
        Таблицы создаются при запуске бота (SQLite, CREATE TABLE). Столбец — текст, число или
        дробное; у каждой таблицы есть столбец id (авто), если не задан свой.
      </p>
    </div>
  );
}
