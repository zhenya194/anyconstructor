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

export function EmbedEditor({ b, upd }: BlockEditorProps<EmbedBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t.blocks.discord.embedTitle}</p>
        <input
          value={b.title}
          placeholder={t.blocks.discord.embedTitlePlaceholder}
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "embed") x.title = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          {t.blocks.discord.embedDescription}
        </p>
        <textarea
          value={b.description}
          rows={3}
          placeholder={t.blocks.discord.embedDescriptionPlaceholder}
          className={`${field} resize-y`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "embed") x.description = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t.blocks.discord.embedColor}</p>
        <div className="flex min-w-0 items-center gap-2">
          <input
            type="color"
            value={b.color || "#5865f2"}
            onChange={(e) =>
              upd((x) => {
                if (x.type === "embed") x.color = normalizeHexColor(e.target.value);
              })
            }
            className="h-9 w-10 shrink-0 cursor-pointer rounded border bg-transparent p-0.5"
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
      <p className="text-xs text-muted-foreground">{t.blocks.discord.embedHint}</p>
    </div>
  );
}

export function SelectMenuEditor({ b, upd }: BlockEditorProps<SelectMenuBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t.blocks.selectMenu.textLabel}</p>
        <textarea
          value={b.text}
          rows={2}
          placeholder={t.blocks.selectMenu.textPlaceholder}
          className={`${field} resize-y`}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "select_menu") x.text = e.target.value;
            })
          }
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          {t.blocks.selectMenu.placeholderLabel}
        </p>
        <input
          value={b.placeholder}
          placeholder={t.blocks.selectMenu.placeholderPlaceholder}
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
          {t.blocks.selectMenu.optionsLabel(MAX_SELECT_OPTIONS)}
        </p>
        {b.options.map((opt, i) => (
          <div key={i} className="flex min-w-0 items-center gap-1">
            <input
              value={opt}
              placeholder={t.blocks.poll.optionPlaceholder(i + 1)}
              className="w-full min-w-0 rounded-lg border bg-transparent px-2 py-1.5 text-sm outline-none focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "select_menu") x.options[i] = e.target.value;
                })
              }
            />
            {b.options.length > 1 && (
              <IconBtn
                label={t.blocks.poll.removeOption}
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
                if (x.type === "select_menu")
                  x.options.push(t.blocks.poll.optionPlaceholder(x.options.length + 1));
              })
            }
            className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
          >
            {t.blocks.poll.addOption}
          </button>
        )}
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          {t.blocks.selectMenu.variableLabel}
        </p>
        <input
          value={b.variable}
          placeholder={t.blocks.selectMenu.variablePlaceholder}
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "select_menu") x.variable = normalizeVariableName(e.target.value);
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t.blocks.selectMenu.hint(b.variable.trim() === "" ? undefined : b.variable.trim())}
      </p>
    </div>
  );
}

export function SetRoleEditor({ b, upd }: BlockEditorProps<SetRoleBlock>) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t.blocks.discord.action}</p>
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
            <SelectItem value="give">{t.blocks.discord.give}</SelectItem>
            <SelectItem value="remove">{t.blocks.discord.remove}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{t.blocks.discord.roleIdLabel}</p>
        <input
          value={b.roleId}
          placeholder={t.blocks.discord.roleIdPlaceholder}
          inputMode="numeric"
          className={field}
          onChange={(e) =>
            upd((x) => {
              if (x.type === "set_role") x.roleId = normalizeUserId(e.target.value);
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">{t.blocks.discord.roleHint}</p>
    </div>
  );
}
