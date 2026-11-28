import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { listTemplateReviews, reviewTemplate, type TemplateReview } from "@/lib/admin";
import { PlatformBadges } from "@/components/PlatformPicker";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useTranslation } from "@/lib/i18n";
import { reviewCopy } from "@/lib/i18n/review-copy";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: ({ context }) => {
    // The seeded administrator account is the only one that may review templates.
    if (!context.user.is_admin) throw redirect({ to: "/dashboard" });
  },
  component: AdminPanel,
});

function StatusBadge({ status }: { status: TemplateReview["status"] }) {
  const { locale } = useTranslation();
  const copy = reviewCopy(locale);
  const label =
    status === "pending" ? copy.pending : status === "approved" ? copy.approved : copy.rejected;
  const tone =
    status === "pending"
      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
      : status === "approved"
        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        : "bg-destructive/10 text-destructive";
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${tone}`}
    >
      {label}
    </span>
  );
}

function AdminPanel() {
  const { user } = Route.useRouteContext();
  const { t, locale } = useTranslation();
  const copy = reviewCopy(locale);
  const qc = useQueryClient();

  const templates = useQuery({
    queryKey: ["template-reviews"],
    queryFn: () => listTemplateReviews(),
  });

  const review = useMutation({
    mutationFn: (input: { id: string; decision: "approve" | "reject" }) =>
      reviewTemplate({ data: input }),
    onSuccess: (result) => {
      toast.success(
        result.status === "approved" ? copy.admin.approveToast : copy.admin.rejectToast,
      );
      qc.invalidateQueries({ queryKey: ["template-reviews"] });
      qc.invalidateQueries({ queryKey: ["marketplace-templates"] });
    },
    onError: () => toast.error(t.errors.generic),
  });

  const list = templates.data ?? [];
  const pending = list.filter((template) => template.status === "pending");
  const reviewed = list.filter((template) => template.status !== "pending");

  function renderCard(template: TemplateReview) {
    return (
      <div key={template.id} className="rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-semibold">{template.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
              <PlatformBadges platforms={["telegram", "discord"]} />
              <StatusBadge status={template.status} />
              <span className="text-muted-foreground">
                · {t.marketplace.commands(template.commandCount)}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => review.mutate({ id: template.id, decision: "approve" })}
              disabled={review.isPending || template.status === "approved"}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Check className="h-4 w-4" />
              {copy.admin.approve}
            </button>
            <button
              type="button"
              onClick={() => review.mutate({ id: template.id, decision: "reject" })}
              disabled={review.isPending || template.status === "rejected"}
              className="inline-flex items-center gap-1 rounded-full border border-destructive/40 px-3 py-1.5 text-sm font-semibold text-destructive hover:bg-secondary disabled:opacity-40"
            >
              <X className="h-4 w-4" />
              {copy.admin.reject}
            </button>
          </div>
        </div>

        {template.description && (
          <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">
            {template.description}
          </p>
        )}

        {template.features.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {template.features.map((feature) => (
              <li key={feature} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {copy.admin.commands}
          </p>
          {template.commands.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">{copy.admin.noCommands}</p>
          ) : (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {template.commands.map((command, index) => (
                <li
                  key={`${command.trigger}-${command.name}-${index}`}
                  className="rounded-md border bg-background px-2 py-0.5 text-xs"
                >
                  {command.trigger === "command" ? `/${command.name}` : command.name}
                  {command.description ? (
                    <span className="text-muted-foreground"> — {command.description}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-4 text-xs text-muted-foreground">
          {copy.admin.submittedBy}: {template.authorEmail}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">
            Bot<span className="text-primary">Forge</span>
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
            <ThemeToggle />
            <Link
              to="/dashboard"
              className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted"
            >
              {copy.admin.back}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">{copy.admin.title}</h1>
            <p className="mt-2 text-muted-foreground">{copy.admin.subtitle}</p>
          </div>
          <span className="rounded-full bg-secondary px-4 py-1.5 text-sm font-semibold">
            {copy.admin.pendingCount(pending.length)}
          </span>
        </div>

        <p className="mt-4 rounded-xl border bg-card p-3 text-sm text-muted-foreground">
          {copy.admin.hint}
        </p>

        {templates.isLoading && <p className="mt-8 text-muted-foreground">{copy.admin.loading}</p>}

        {!templates.isLoading && pending.length === 0 && (
          <div className="mt-8 rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
            {copy.admin.empty}
          </div>
        )}

        {pending.length > 0 && <div className="mt-6 space-y-3">{pending.map(renderCard)}</div>}

        {reviewed.length > 0 && (
          <div className="mt-10 space-y-3 border-t pt-6">{reviewed.map(renderCard)}</div>
        )}
      </main>
    </div>
  );
}
