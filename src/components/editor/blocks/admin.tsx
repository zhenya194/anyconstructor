import { useTranslation } from "@/lib/i18n";
import { X } from "lucide-react";
import {
  ADMIN_PERMISSIONS,
  MAX_ADMINS,
  normalizeUserId,
  type AdminBlock,
  type AdminIfBlock,
} from "@/lib/flow";
import { field, type BlockEditorProps } from "./common";
import { IconBtn } from "../IconBtn";
import { NestedBlocks } from "./NestedBlocks";

export function AdminEditor({ b, upd, cid }: BlockEditorProps<AdminBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      {b.admins.map((a, ai) => (
        <div
          key={ai}
          className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/[0.06] p-2"
        >
          <div className="flex items-center gap-1">
            <input
              value={a.userId}
              placeholder="ID пользователя, напр. 123456789"
              inputMode="numeric"
              className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "admin") x.admins[ai]!.userId = normalizeUserId(e.target.value);
                })
              }
            />
            <IconBtn
              label="Убрать администратора"
              onClick={() =>
                upd((x) => {
                  if (x.type === "admin") x.admins.splice(ai, 1);
                })
              }
            >
              <X className="h-3.5 w-3.5" />
            </IconBtn>
          </div>
          <div className="flex flex-wrap gap-1">
            {ADMIN_PERMISSIONS.map((p) => {
              const on = a.permissions.includes(p.key);
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type !== "admin") return;
                      const cur = x.admins[ai]!;
                      cur.permissions = on
                        ? cur.permissions.filter((k) => k !== p.key)
                        : [...cur.permissions, p.key];
                    })
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${
                    on
                      ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
                      : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {b.admins.length < MAX_ADMINS && (
        <button
          type="button"
          onClick={() =>
            upd((x) => {
              if (x.type === "admin") x.admins.push({ userId: "", permissions: [] });
            })
          }
          className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 dark:text-orange-400"
        >
          + Администратор
        </button>
      )}
      <p className="text-xs text-muted-foreground">
        Администраторы назначаются по ID пользователя — назначить можно до {MAX_ADMINS}.
      </p>
    </div>
  );
}

export function AdminIfEditor({ b, upd, cid }: BlockEditorProps<AdminIfBlock>) {
  const { t } = useTranslation();
  return (
    <NestedBlocks
      cid={cid}
      b={b}
      upd={upd}
      opts={{
        accent: "orange",
        emptyText: "Перетащите сюда блоки для администратора",
        footerNote: "Выполняется только для администраторов",
      }}
    />
  );
}
