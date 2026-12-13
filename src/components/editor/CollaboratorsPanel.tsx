import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Trash2, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import {
  addCollaborator,
  cancelInvite,
  listCollaborators,
  listPendingInvites,
  removeCollaborator,
  updateCollaborator,
} from "@/lib/bots";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import {
  DEFAULT_INVITE_TTL_DAYS,
  INVITE_TTL_DAYS,
  invitePermissions,
  NO_PERMISSIONS,
  type BotPermissions,
  type BotRole,
  type CollaboratorRole,
} from "@/lib/roles";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Props = {
  botId: string;
  role: BotRole;
  permissions: BotPermissions;
};

const PERMISSION_KEYS = ["host", "secrets", "invite", "data", "publish"] as const;

/**
 * «Соавторы» sidebar pane: collaborator list with an inline role switch and a
 * ⋯ menu (permissions, remove), pending invites with their expiry, and — for
 * owners / members allowed to invite — an invite form with role buttons,
 * permission checkboxes and an invite lifetime.
 */
export function CollaboratorsPanel({ botId, role, permissions }: Props) {
  const { t, locale } = useTranslation();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<CollaboratorRole>("editor");
  const [invitePerms, setInvitePerms] = useState<BotPermissions>(NO_PERMISSIONS);
  const [ttlDays, setTtlDays] = useState<number>(DEFAULT_INVITE_TTL_DAYS);
  const [permTarget, setPermTarget] = useState<{
    userId: string;
    name: string;
    role: CollaboratorRole;
  } | null>(null);
  const [permDraft, setPermDraft] = useState<BotPermissions>(NO_PERMISSIONS);

  const isOwner = role === "owner";
  const canInvite = isOwner || permissions.invite;

  const collaborators = useQuery({
    queryKey: ["collaborators", botId],
    queryFn: () => listCollaborators({ data: { botId } }),
  });

  const pendingInvites = useQuery({
    queryKey: ["pending-invites", botId],
    queryFn: () => listPendingInvites({ data: { botId } }),
  });

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["collaborators", botId] });
    qc.invalidateQueries({ queryKey: ["pending-invites", botId] });
  }

  const invite = useMutation({
    mutationFn: (value: string) =>
      addCollaborator({
        data: {
          botId,
          email: value,
          role: inviteRole,
          // A viewer never gets grants, even if the editor's draft still has them.
          permissions: invitePermissions(inviteRole, invitePerms),
          ttlDays,
        },
      }),
    onSuccess: () => {
      setEmail("");
      toast.success(t.collab.inviteSent);
      invalidate();
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const update = useMutation({
    mutationFn: (v: {
      userId: string;
      role: CollaboratorRole;
      permissions: BotPermissions;
      kind: "role" | "permissions";
    }) =>
      updateCollaborator({
        data: { botId, userId: v.userId, role: v.role, permissions: v.permissions },
      }),
    onSuccess: (_data, v) => {
      toast.success(v.kind === "role" ? t.collab.roleUpdated : t.collab.permissionsUpdated);
      invalidate();
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => removeCollaborator({ data: { botId, userId } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const cancel = useMutation({
    mutationFn: (inviteId: string) => cancelInvite({ data: { botId, inviteId } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (invite.isPending) return;
    const value = email.trim().toLowerCase();
    if (value) invite.mutate(value);
  }

  function togglePermission(key: keyof BotPermissions) {
    setInvitePerms((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function openPermissions(c: {
    id: string;
    display_name: string | null;
    email: string;
    role: CollaboratorRole;
    permissions: BotPermissions;
  }) {
    setPermTarget({ userId: c.id, name: c.display_name || c.email, role: c.role });
    setPermDraft(c.permissions);
  }

  function changeRole(
    c: {
      id: string;
      role: CollaboratorRole;
      permissions: BotPermissions;
    },
    next: CollaboratorRole,
  ) {
    if (next === c.role) return;
    // Keep the editor's grants when the role changes, so switching back to editor
    // restores them. Viewers never act on the stored grants.
    update.mutate({ userId: c.id, role: next, permissions: c.permissions, kind: "role" });
  }

  /** Autosaves a single grant toggle; the dialog stays open. Viewers get none. */
  function toggleCollaboratorPermission(key: keyof BotPermissions) {
    if (!permTarget || permTarget.role === "viewer" || update.isPending) return;
    const previous = permDraft[key];
    const next = { ...permDraft, [key]: !previous };
    setPermDraft(next);
    update.mutate(
      {
        userId: permTarget.userId,
        role: permTarget.role,
        permissions: next,
        kind: "permissions",
      },
      {
        // Keep the checkbox honest when the autosave fails.
        onError: () => setPermDraft((prev) => ({ ...prev, [key]: previous })),
      },
    );
  }

  function formatDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(locale, { dateStyle: "short" });
  }

  const list = collaborators.data ?? [];
  const invites = pendingInvites.data ?? [];
  const isEmpty = list.length === 0 && invites.length === 0;

  const permissionLabels: Record<keyof BotPermissions, string> = {
    host: t.collab.permissionHost,
    secrets: t.collab.permissionSecrets,
    invite: t.collab.permissionInvite,
    data: t.collab.permissionData,
    publish: t.collab.permissionPublish,
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="flex items-center gap-2 border-b px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Users className="h-4 w-4" />
        {t.collab.title}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {collaborators.isLoading ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">…</div>
        ) : isEmpty ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">—</div>
        ) : (
          <>
            {list.map((c) => {
              const name = c.display_name || c.email;
              return (
                <div
                  key={c.id}
                  className="flex items-center gap-2 border-b px-3 py-2.5 last:border-b-0"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                    {name[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{name}</div>
                    {c.display_name && (
                      <div className="truncate text-xs text-muted-foreground">{c.email}</div>
                    )}
                  </div>
                  {isOwner && (
                    <>
                      <select
                        value={c.role}
                        onChange={(e) => changeRole(c, e.target.value as CollaboratorRole)}
                        disabled={update.isPending}
                        aria-label={t.collab.role}
                        title={t.collab.role}
                        className="shrink-0 rounded-md border bg-background px-1.5 py-1 text-[11px] font-semibold outline-none focus:border-primary disabled:opacity-50"
                      >
                        <option value="editor">{t.collab.roleEditor}</option>
                        <option value="viewer">{t.collab.roleViewer}</option>
                      </select>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            title={t.collab.actions}
                            aria-label={t.collab.actions}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openPermissions(c)}>
                            {t.collab.changePermissions}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => {
                              if (window.confirm(t.collab.removeConfirm)) remove.mutate(c.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                            {t.collab.remove}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}
                </div>
              );
            })}
            {invites.map((inv) => {
              const name = inv.display_name || inv.email;
              return (
                <div
                  key={inv.id}
                  className="flex items-center gap-2 border-b px-3 py-2.5 last:border-b-0 opacity-80"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-primary text-xs font-bold text-primary">
                    {name[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {inv.role === "viewer" ? t.collab.roleViewer : t.collab.roleEditor}
                      {" · "}
                      {t.collab.expires} {formatDate(inv.expires_at)}
                    </div>
                  </div>
                  {canInvite && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(t.collab.cancelInviteConfirm)) cancel.mutate(inv.id);
                      }}
                      disabled={cancel.isPending}
                      title={t.collab.cancelInvite}
                      aria-label={t.collab.cancelInvite}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-destructive hover:bg-secondary disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {canInvite ? (
        <form onSubmit={submit} className="space-y-2 border-t px-3 py-3">
          <div className="flex items-center gap-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t.collab.invitePlaceholder}
              className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={invite.isPending || !email.trim()}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" />
              {t.collab.invite}
            </button>
          </div>
          <div className="flex gap-1" role="group" aria-label={t.collab.role}>
            {(["editor", "viewer"] as const).map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={inviteRole === r}
                onClick={() => setInviteRole(r)}
                className={
                  inviteRole === r
                    ? "flex-1 rounded-lg border border-primary bg-primary/10 px-2 py-1.5 text-xs font-semibold text-primary"
                    : "flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-secondary"
                }
              >
                {r === "editor" ? t.collab.roleEditor : t.collab.roleViewer}
              </button>
            ))}
          </div>
          <div className="space-y-1" aria-disabled={inviteRole === "viewer"}>
            {PERMISSION_KEYS.map((key) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
              >
                <Checkbox
                  checked={inviteRole !== "viewer" && invitePerms[key]}
                  disabled={inviteRole === "viewer"}
                  onCheckedChange={() => togglePermission(key)}
                />
                {permissionLabels[key]}
              </label>
            ))}
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            {t.collab.inviteLifetime}
            <select
              value={ttlDays}
              onChange={(e) => setTtlDays(Number(e.target.value))}
              className="rounded-md border bg-background px-1.5 py-1 text-[11px] outline-none focus:border-primary"
            >
              {INVITE_TTL_DAYS.map((days) => (
                <option key={days} value={days}>
                  {t.collab.days(days)}
                </option>
              ))}
            </select>
          </label>
        </form>
      ) : (
        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          {role === "viewer" ? t.collab.youAreViewer : t.collab.youAreEditor}
        </div>
      )}
      {isOwner && (
        <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">
          {t.collab.youAreOwner}
        </div>
      )}

      <Dialog
        open={permTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPermTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.collab.changePermissions}</DialogTitle>
          </DialogHeader>
          <p className="truncate text-sm text-muted-foreground">{permTarget?.name}</p>
          {permTarget?.role === "viewer" ? (
            <p className="py-2 text-sm text-muted-foreground">{t.collab.viewerNoPermissions}</p>
          ) : (
            <div className="space-y-2 py-2">
              {PERMISSION_KEYS.map((key) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={permDraft[key]}
                    disabled={update.isPending}
                    onCheckedChange={() => toggleCollaboratorPermission(key)}
                  />
                  {permissionLabels[key]}
                </label>
              ))}
            </div>
          )}
          <DialogFooter>
            <button
              type="button"
              onClick={() => setPermTarget(null)}
              className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              {t.editor.cancel}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
