import { useTranslation } from "@/lib/i18n";
import { X } from "lucide-react";
import {
  ADMIN_PERMISSION_KEYS,
  MAX_ADMINS,
  normalizeUserId,
  type AdminBlock,
  type AdminIfBlock,
  type AdminPermission,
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
              placeholder={t.blocks.admin.userIdPlaceholder}
              inputMode="numeric"
              className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "admin") x.admins[ai]!.userId = normalizeUserId(e.target.value);
                })
              }
            />
            <IconBtn
              label={t.blocks.admin.removeAdmin}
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
            {ADMIN_PERMISSION_KEYS.map((key) => {
              const on = a.permissions.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type !== "admin") return;
                      const cur = x.admins[ai]!;
                      cur.permissions = on
                        ? cur.permissions.filter((k) => k !== key)
                        : [...cur.permissions, key];
                    })
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs transition ${
                    on
                      ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
                      : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
                  }`}
                >
                  {t.editor.adminPermissions[key]}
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
          {t.blocks.admin.addAdmin}
        </button>
      )}
      <p className="text-xs text-muted-foreground">{t.blocks.admin.hint(MAX_ADMINS)}</p>
    </div>
  );
}

export function AdminIfEditor({ b, upd, cid }: BlockEditorProps<AdminIfBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        {t.blocks.admin.requiresPerm}
        <select
          value={b.permission}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "admin_if") x.permission = e.target.value as AdminPermission;
            })
          }
          className="rounded-md border bg-background px-2 py-1 text-sm outline-none focus:border-orange-500"
        >
          {ADMIN_PERMISSION_KEYS.map((key) => (
            <option key={key} value={key}>
              {t.editor.adminPermissions[key]}
            </option>
          ))}
        </select>
      </label>
      <NestedBlocks
        cid={cid}
        b={b}
        upd={upd}
        opts={{
          accent: "orange",
          emptyText: t.blocks.admin.emptyText,
          footerNote: t.blocks.admin.footerNote,
        }}
      />
    </div>
  );
}
