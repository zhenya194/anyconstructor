import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { deleteBotSecret, listBotSecrets, saveBotSecret } from "@/lib/secrets";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import type { BotPermissions, BotRole } from "@/lib/roles";

type Props = {
  botId: string;
  role: BotRole;
  permissions: BotPermissions;
};

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/**
 * «Секреты» sidebar tab: per-bot API keys/tokens stored encrypted on the server.
 * The client only ever sees names and timestamps — values are write-only.
 * Owners and editors with the «secrets» permission can add/replace/delete;
 * everyone else with access sees the list read-only.
 */
export function SecretsPanel({ botId, role, permissions }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const canManage = role === "owner" || permissions.secrets;
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);

  const secrets = useQuery({
    queryKey: ["secrets", botId],
    queryFn: () => listBotSecrets({ data: { botId } }),
  });

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["secrets", botId] });
  }

  const activeName = (editing ?? name).trim();
  const canSubmit = NAME_RE.test(activeName) && value.length > 0;

  const save = useMutation({
    mutationFn: () => saveBotSecret({ data: { botId, name: activeName, value } }),
    onSuccess: () => {
      setName("");
      setValue("");
      setEditing(null);
      toast.success(t.editor.secrets.saved);
      invalidate();
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const remove = useMutation({
    mutationFn: (secretName: string) => deleteBotSecret({ data: { botId, name: secretName } }),
    onSuccess: () => {
      if (editing) setEditing(null);
      toast.success(t.editor.secrets.deleted);
      invalidate();
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (save.isPending || !canSubmit) return;
    save.mutate();
  }

  function startEdit(secretName: string) {
    setEditing(secretName);
    setName(secretName);
    setValue("");
  }

  function cancelEdit() {
    setEditing(null);
    setName("");
    setValue("");
  }

  const list = secrets.data ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex items-center gap-2 border-b px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <KeyRound className="h-4 w-4" />
        {t.editor.secrets.title}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="border-b px-4 py-2.5 text-[11px] leading-snug text-muted-foreground">
          {t.editor.secrets.hint}
        </p>
        {secrets.isLoading ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">…</div>
        ) : list.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            {t.editor.secrets.empty}
          </div>
        ) : (
          list.map((secret) => (
            <div
              key={secret.id}
              className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary">
                <KeyRound className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-xs font-semibold">{secret.name}</div>
                <div className="truncate text-[10px] text-muted-foreground">
                  {t.editor.secrets.stored} · {new Date(secret.updated_at).toLocaleDateString()}
                </div>
              </div>
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(secret.name)}
                    title={t.editor.secrets.save}
                    aria-label={t.editor.secrets.save}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(t.editor.secrets.deleteConfirm))
                        remove.mutate(secret.name);
                    }}
                    disabled={remove.isPending}
                    title={t.editor.secrets.delete}
                    aria-label={t.editor.secrets.delete}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-destructive hover:bg-secondary disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          ))
        )}
      </div>

      {canManage ? (
        <form onSubmit={submit} className="border-t px-3 py-3">
          {editing ? (
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                <span className="text-foreground">{editing}</span>
              </p>
              <button
                type="button"
                onClick={cancelEdit}
                title={t.editor.cancel}
                aria-label={t.editor.cancel}
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t.editor.secrets.nameLabel}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.editor.secrets.namePlaceholder}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-primary"
              />
            </label>
          )}
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t.editor.secrets.valueLabel}
            <input
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t.editor.secrets.valuePlaceholder}
              autoComplete="new-password"
              spellCheck={false}
              maxLength={4096}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-xs outline-none focus:border-primary"
            />
          </label>
          <button
            type="submit"
            disabled={save.isPending || !canSubmit}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {editing ? t.editor.secrets.save : t.editor.secrets.add}
          </button>
        </form>
      ) : (
        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          {t.errors.permissionDenied}
        </div>
      )}
    </div>
  );
}
