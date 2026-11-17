import {
  ChevronDown,
  CornerDownRight,
  Database,
  Eraser,
  Flag,
  GitBranch,
  Hourglass,
  KeyboardOff,
  Link2,
  ListPlus,
  Menu,
  MessageCircleQuestion,
  MessageSquareX,
  Pin,
  RotateCcw,
  Search,
  ShieldCheck,
  SquarePen,
  Tag,
  UserCheck,
  Variable,
  Webhook,
} from "lucide-react";
import { ADMIN_PERMISSIONS, type Block, type InitBlock } from "@/lib/flow";

export function PreviewBlock({ b }: { b: Block | InitBlock }) {
  const bubble =
    "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  const empty = <span className="text-muted-foreground">Пустое сообщение</span>;
  switch (b.type) {
    case "admin":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Администраторы
          </p>
          {b.admins.map((a, i) => (
            <div key={i} className="text-xs">
              <p className="font-medium">{a.userId ? `ID ${a.userId}` : "ID не указан"}</p>
              <p className="text-[10px] text-muted-foreground">
                {a.permissions.length > 0
                  ? a.permissions
                      .map((k) => ADMIN_PERMISSIONS.find((p) => p.key === k)?.label)
                      .join(" · ")
                  : "права не выбраны"}
              </p>
            </div>
          ))}
        </div>
      );
    case "message":
      return <p className={bubble}>{b.text || empty}</p>;
    case "admin_if":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <UserCheck className="h-3.5 w-3.5" /> Если пользователь админ
          </p>
          <div className="space-y-2 border-l-2 border-dashed border-orange-500/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">Не-админ пропускает блок</p>
        </div>
      );
    case "fsm_set":
      return (
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <Flag className="h-3.5 w-3.5" /> Шаг: {b.step || "не указан"}
          </p>
        </div>
      );
    case "fsm_reset":
      return (
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <RotateCcw className="h-3.5 w-3.5" /> Сброс шага
          </p>
        </div>
      );
    case "fsm_if":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <GitBranch className="h-3.5 w-3.5" /> Если шаг: {b.step || "не указан"}
          </p>
          <div className="space-y-2 border-l-2 border-dashed border-green-800/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
        </div>
      );
    case "fsm_listen":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <Hourglass className="h-3.5 w-3.5" /> Любое сообщение на шаге: {b.step || "не указан"}
          </p>
          {b.variable && <p className="text-[10px] text-muted-foreground">Текст → {b.variable}</p>}
          <div className="space-y-2 border-l-2 border-dashed border-green-800/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
        </div>
      );
    case "commands_menu":
      return (
        <div className="max-w-[85%] space-y-1 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Menu className="h-3.5 w-3.5" /> Команды в меню
          </p>
          <p className="text-xs">
            {b.all
              ? "все команды"
              : b.commands.length > 0
                ? b.commands.map((n) => `/${n}`).join(" ")
                : "не выбраны"}
          </p>
        </div>
      );
    case "buttons":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <div className="grid grid-cols-2 gap-1">
            {b.buttons.map((btn, i) => (
              <span
                key={i}
                className="flex items-center justify-center gap-1 truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-xs text-primary"
              >
                {btn.kind === "url" && <Link2 className="h-3 w-3 shrink-0" />}
                {btn.label || "…"}
              </span>
            ))}
          </div>
        </div>
      );
    case "select_menu":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <p className="flex items-center justify-between gap-2 rounded-lg bg-secondary px-2 py-1.5 text-xs text-primary">
            <span className="truncate">{b.placeholder || "Выберите вариант"}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </p>
          <p className="text-[10px] text-muted-foreground">
            {b.options.length} вариант(ов){b.variable ? ` → «${b.variable}»` : ""}
          </p>
        </div>
      );
    case "poll":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Опрос"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className="flex items-center gap-2 rounded-lg bg-secondary px-2 py-1.5 text-xs text-primary"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-primary" />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
        </div>
      );
    case "quiz":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Викторина"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${i === b.correct ? "bg-primary/15 text-foreground" : "bg-secondary text-primary"}`}
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border border-primary ${i === b.correct ? "bg-primary" : ""}`}
                />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
          {b.explanation && <p className="text-[10px] text-muted-foreground">{b.explanation}</p>}
        </div>
      );
    case "reaction":
      return (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={b.big ? "text-2xl" : "text-base"}>{b.emoji}</span> реакция на сообщение
          пользователя
        </p>
      );
    case "ask":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <MessageCircleQuestion className="h-3 w-3" /> сохранит ответ
            {b.variable ? ` в «${b.variable}»` : ""}
          </p>
        </div>
      );
    case "set_variable":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Variable className="h-3 w-3" /> {b.variable || "…"} = {b.value || "…"}
        </p>
      );
    case "pin_message":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Pin className="h-3 w-3" /> закрепит сообщение бота
        </p>
      );
    case "delete_message":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <MessageSquareX className="h-3 w-3" /> удалит{" "}
          {b.target === "user" ? "сообщение пользователя" : "сообщение бота"}
        </p>
      );
    case "http_request":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Webhook className="h-3 w-3" /> {b.method} {b.url || "…"}
          {b.variable ? ` → «${b.variable}»` : ""}
        </p>
      );
    case "goto":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <CornerDownRight className="h-3 w-3" /> переход к /{b.command || "…"}
        </p>
      );
    case "delay":
      return <p className="text-center text-xs text-muted-foreground">⏱ пауза {b.seconds} сек.</p>;
    case "reply_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <div className="space-y-1 rounded-xl bg-secondary p-1.5">
            {b.rows.map((row, ri) => (
              <div key={ri} className="flex gap-1">
                {row.map((l, i) => (
                  <span
                    key={i}
                    className="flex-1 truncate rounded-lg bg-background px-2 py-1.5 text-center text-xs"
                  >
                    {l || "…"}
                  </span>
                ))}
              </div>
            ))}
            {b.placeholder && (
              <p className="px-2 pb-0.5 text-[10px] text-muted-foreground">{b.placeholder}</p>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Клавиатура под полем ввода{b.oneTime ? ", скроется после нажатия" : ""}
          </p>
        </div>
      );
    case "remove_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <KeyboardOff className="h-3 w-3" /> клавиатура скрыта
          </p>
        </div>
      );
    case "db_init":
      return (
        <div className="max-w-[85%] space-y-1 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Database className="h-3.5 w-3.5" /> Таблицы БД
          </p>
          {b.tables.length === 0 && (
            <p className="text-[10px] text-muted-foreground">таблицы не заданы</p>
          )}
          {b.tables.map((t, i) => (
            <p key={i} className="truncate text-xs">
              <span className="font-medium">{t.name || "…"}</span>{" "}
              <span className="text-muted-foreground">
                {t.columns
                  .filter((c) => c.name)
                  .map((c) => `${c.name}:${c.type}`)
                  .join(", ") || "без столбцов"}
              </span>
            </p>
          ))}
        </div>
      );
    case "db_insert":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <ListPlus className="h-3 w-3" /> в {b.table || "…"}:{" "}
          {b.values
            .filter((v) => v.column)
            .map((v) => `${v.column}=${v.value || "…"}`)
            .join(", ") || "…"}
        </p>
      );
    case "db_get":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <Search className="h-3 w-3" /> из {b.table || "…"}.{b.column || "*"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : ""}{" "}
          → «{b.variable || "…"}»
        </p>
      );
    case "db_update":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <SquarePen className="h-3 w-3" /> {b.table || "…"}:{" "}
          {b.values
            .filter((v) => v.column)
            .map((v) => `${v.column}=${v.value || "…"}`)
            .join(", ") || "…"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : ""}
        </p>
      );
    case "db_delete":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <Eraser className="h-3 w-3" /> удалить из {b.table || "…"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : " (все записи)"}
        </p>
      );
    case "embed":
      return (
        <div
          className="max-w-[85%] rounded-r-lg border-l-4 bg-muted/50 p-2 text-xs shadow-xs"
          style={{ borderLeftColor: b.color || "var(--color-primary)" }}
        >
          {b.title && <p className="truncate font-semibold">{b.title}</p>}
          {b.description && (
            <p className="line-clamp-2 whitespace-pre-wrap text-muted-foreground">
              {b.description}
            </p>
          )}
          {!b.title && !b.description && (
            <p className="italic text-muted-foreground">Embed-сообщение</p>
          )}
        </div>
      );
    case "set_role":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Tag className="h-3 w-3" />
          {b.action === "give" ? "Выдать роль" : "Забрать роль"}: {b.roleId || "ID роли"}
        </p>
      );
  }
}
