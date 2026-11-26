import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { acceptInvite, getInvite } from "@/lib/bots";
import { MailButton } from "@/components/MailButton";
import { MarketplaceLink } from "@/components/MarketplaceLink";
import { ThemeToggle } from "@/components/ThemeToggle";
import { localizeServerError, useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/invite/$token")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = Route.useParams();
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [joining, setJoining] = useState(false);

  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => getInvite({ data: { token } }),
    retry: false,
  });

  async function join() {
    setJoining(true);
    try {
      const { botId } = await acceptInvite({ data: { token } });
      qc.invalidateQueries({ queryKey: ["bots"] });
      qc.invalidateQueries({ queryKey: ["mails"] });
      toast.success(t.collab.inviteAccepted);
      navigate({ to: "/bots/$id", params: { id: botId } });
    } catch (err) {
      toast.error(localizeServerError(err, t));
      setJoining(false);
    }
  }

  const data = invite.data;
  const wrongAccount = data != null && data.email.toLowerCase() !== user.email.toLowerCase();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 py-4">
          <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
            {t.account.backToBots}
          </Link>
          <div className="flex items-center gap-4">
            <MarketplaceLink className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary" />
            <MailButton />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-md rounded-2xl border bg-card p-6 text-center">
          {invite.isLoading ? (
            <p className="py-6 text-muted-foreground">{t.dashboard.loading}</p>
          ) : !data ? (
            <>
              <Users className="mx-auto h-10 w-10 text-muted-foreground/60" />
              <h1 className="mt-4 text-xl font-bold">{t.collab.invitePageTitle}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t.collab.inviteNotFound}</p>
              <Link
                to="/dashboard"
                className="mt-6 inline-flex rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90"
              >
                {t.account.backToBots}
              </Link>
            </>
          ) : wrongAccount ? (
            <>
              <Users className="mx-auto h-10 w-10 text-muted-foreground/60" />
              <h1 className="mt-4 text-xl font-bold">{t.collab.invitePageTitle}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t.collab.inviteWrongAccount}</p>
              <p className="mt-3 text-xs text-muted-foreground">{data.email}</p>
              <Link
                to="/dashboard"
                className="mt-6 inline-flex rounded-xl bg-secondary px-6 py-3 font-semibold hover:bg-muted"
              >
                {t.account.backToBots}
              </Link>
            </>
          ) : (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Users className="h-6 w-6" />
              </div>
              <h1 className="mt-4 text-xl font-bold">{t.collab.invitePageTitle}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t.collab.invitePageText}</p>
              <p className="mt-5 text-lg font-semibold">«{data.botName}»</p>
              <p className="mt-1 text-xs text-muted-foreground">{data.inviterName}</p>
              <button
                type="button"
                disabled={joining}
                onClick={join}
                className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {t.collab.inviteJoin}
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
