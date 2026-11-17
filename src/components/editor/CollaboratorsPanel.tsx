import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import {
  addCollaborator,
  cancelInvite,
  listCollaborators,
  listPendingInvites,
  removeCollaborator,
} from "@/lib/bots";
import { localizeServerError, useTranslation } from "@/lib/i18n";

type Props = {
  botId: string;
  role: "owner" | "editor";
};

/** Sidebar pane with the bot's collaborators: list, pending invites and (for the owner) the invite form. */
export function CollaboratorsPanel({ botId, role }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const isOwner = role === "owner";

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
    mutationFn: (value: string) => addCollaborator({ data: { botId, email: value } }),
    onSuccess: () => {
      setEmail("");
      toast.success(t.collab.inviteSent);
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

  const list = collaborators.data ?? [];
  const invites = pendingInvites.data ?? [];
  const isEmpty = list.length === 0 && invites.length === 0;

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
                  className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0"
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
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(t.collab.removeConfirm)) remove.mutate(c.id);
                      }}
                      disabled={remove.isPending}
                      title={t.collab.remove}
                      aria-label={t.collab.remove}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-destructive hover:bg-secondary disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
            {invites.map((inv) => {
              const name = inv.display_name || inv.email;
              return (
                <div
                  key={inv.id}
                  className="flex items-center gap-3 border-b px-4 py-2.5 last:border-b-0 opacity-80"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-primary text-xs font-bold text-primary">
                    {name[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {inv.display_name ? `${inv.email} · ` : ""}
                      {t.collab.pendingBadge}
                    </div>
                  </div>
                  {isOwner && (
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

      {isOwner ? (
        <form onSubmit={submit} className="flex items-center gap-2 border-t px-3 py-3">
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
        </form>
      ) : (
        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          {t.collab.youAreEditor}
        </div>
      )}
      {isOwner && (
        <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">
          {t.collab.youAreOwner}
        </div>
      )}
    </div>
  );
}
