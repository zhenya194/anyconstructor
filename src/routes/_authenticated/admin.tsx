import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import {
  deleteReviewComment,
  getHostingAdminData,
  listReviewComments,
  listTemplateReviews,
  reviewTemplate,
  saveHostingSettings,
  type AdminTemplateReviewItem,
  type TemplateReview,
} from "@/lib/admin";
import type { AppSettings } from "@/lib/app-settings";
import {
  AI_PROVIDERS,
  AI_PROVIDER_ENV,
  DEFAULT_AI_SETTINGS,
  modelsForProvider,
} from "@/lib/ai-providers";
import { AdminUsersPanel } from "@/components/AdminUsersPanel";
import { PlatformBadges } from "@/components/PlatformPicker";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useTranslation } from "@/lib/i18n";
import { reviewCopy } from "@/lib/i18n/review-copy";
import { hostingCopy, type HostingCopy } from "@/lib/i18n/hosting-copy";
import { userAdminCopy } from "@/lib/i18n/user-admin-copy";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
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

function NumField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
      />
    </label>
  );
}

function SettingsForm({
  settings,
  copy,
  saving,
  onSave,
}: {
  settings: AppSettings;
  copy: HostingCopy;
  saving: boolean;
  onSave: (next: AppSettings) => void;
}) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const setHosting = <K extends keyof AppSettings["hosting"]>(
    key: K,
    value: AppSettings["hosting"][K],
  ) => setDraft((d) => ({ ...d, hosting: { ...d.hosting, [key]: value } }));
  const chooseProvider = (provider: AppSettings["ai"]["provider"]) =>
    setDraft((d) => ({ ...d, ai: { provider, model: "" } }));
  const a = copy.admin;
  // Older stored settings may predate the AI section.
  const ai = draft.ai ?? DEFAULT_AI_SETTINGS;
  const modelOptions = modelsForProvider(ai.provider);

  return (
    <section className="mt-8 rounded-2xl border bg-card p-5">
      <h2 className="text-xl font-bold">{a.settingsTitle}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{a.settingsHint}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <NumField
          label={a.memoryTelegram}
          value={draft.hosting.telegramMemoryMb}
          onChange={(v) => setHosting("telegramMemoryMb", v)}
        />
        <NumField
          label={a.memoryDiscord}
          value={draft.hosting.discordMemoryMb}
          onChange={(v) => setHosting("discordMemoryMb", v)}
        />
        <NumField
          label={a.cpuPercent}
          value={draft.hosting.cpuPercent}
          onChange={(v) => setHosting("cpuPercent", v)}
        />
        <NumField
          label={a.resourcePoll}
          value={draft.hosting.resourcePollMs}
          onChange={(v) => setHosting("resourcePollMs", v)}
        />
        <NumField
          label={a.stable}
          value={draft.hosting.stableMs}
          onChange={(v) => setHosting("stableMs", v)}
        />
        <NumField
          label={a.maxRestarts}
          value={draft.hosting.maxRestartAttempts}
          onChange={(v) => setHosting("maxRestartAttempts", v)}
        />
        <NumField
          label={a.healthCheck}
          value={draft.hosting.healthCheckMs}
          onChange={(v) => setHosting("healthCheckMs", v)}
        />
        <NumField
          label={a.healthThreshold}
          value={draft.hosting.healthFailureThreshold}
          onChange={(v) => setHosting("healthFailureThreshold", v)}
        />
        <NumField
          label={a.logKeep}
          value={draft.hosting.logKeepRows}
          onChange={(v) => setHosting("logKeepRows", v)}
        />
        <NumField
          label={a.logRotate}
          value={draft.hosting.logRotateBytes}
          onChange={(v) => setHosting("logRotateBytes", v)}
        />
        <NumField
          label={a.logRotateFiles}
          value={draft.hosting.logRotateFiles}
          onChange={(v) => setHosting("logRotateFiles", v)}
        />
        <label className="block text-sm">
          <span className="text-muted-foreground">{a.pythonPath}</span>
          <input
            value={draft.pythonPath}
            onChange={(e) => setDraft((d) => ({ ...d, pythonPath: e.target.value }))}
            placeholder="python3"
            className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          />
          <span className="mt-1 block text-xs text-muted-foreground">{a.pythonHint}</span>
        </label>
      </div>
      <div className="mt-6 border-t pt-4">
        <h3 className="font-semibold">{a.aiTitle}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{a.aiHint}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-muted-foreground">{a.aiProvider}</span>
            <select
              value={ai.provider}
              onChange={(e) => chooseProvider(e.target.value as AppSettings["ai"]["provider"])}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
            >
              {AI_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider === "claude"
                    ? "Claude"
                    : provider === "openai"
                      ? "OpenAI"
                      : "OpenRouter"}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted-foreground">
              {AI_PROVIDER_ENV[ai.provider]}
            </span>
          </label>
          <label className="block text-sm">
            <span className="text-muted-foreground">{a.aiModel}</span>
            <select
              value={ai.model}
              onChange={(e) => setDraft((d) => ({ ...d, ai: { ...d.ai, model: e.target.value } }))}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
            >
              <option value="">{a.aiModelDefault}</option>
              {modelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} · {model.free ? a.aiFree : a.aiPaid}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted-foreground">{a.aiModelHint}</span>
          </label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.hosting.webhookEnabled}
            onChange={(e) => setHosting("webhookEnabled", e.target.checked)}
          />
          {a.webhookEnabled}
        </label>
      </div>
      <button
        type="button"
        onClick={() => onSave(draft)}
        disabled={saving}
        className="mt-4 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {a.save}
      </button>
    </section>
  );
}

function AdminPanel() {
  const { user } = Route.useRouteContext();
  const { t, locale } = useTranslation();
  const copy = reviewCopy(locale);
  const hostingText = hostingCopy(locale);
  const userText = userAdminCopy(locale);
  const qc = useQueryClient();

  const hostingData = useQuery({
    queryKey: ["hosting-admin"],
    queryFn: () => getHostingAdminData(),
  });

  const saveSettings = useMutation({
    mutationFn: (settings: AppSettings) => saveHostingSettings({ data: settings }),
    onSuccess: () => {
      toast.success(hostingText.admin.saved);
      qc.invalidateQueries({ queryKey: ["hosting-admin"] });
    },
    onError: () => toast.error(t.errors.generic),
  });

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

  const reviewComments = useQuery({
    queryKey: ["admin-review-comments"],
    queryFn: () => listReviewComments(),
  });

  const deleteComment = useMutation({
    mutationFn: (id: string) => deleteReviewComment({ data: { id } }),
    onSuccess: () => {
      toast.success(copy.admin.reviewDeleted);
      qc.invalidateQueries({ queryKey: ["admin-review-comments"] });
      qc.invalidateQueries({ queryKey: ["marketplace-templates"] });
    },
    onError: () => toast.error(t.errors.generic),
  });

  const list = templates.data ?? [];
  const pending = list.filter((template) => template.status === "pending");
  const reviewed = list.filter((template) => template.status !== "pending");

  function renderReviewComment(item: AdminTemplateReviewItem) {
    return (
      <article key={item.id} className="rounded-xl border bg-background p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{item.authorName || item.authorEmail}</span>
              <span className="text-muted-foreground">{item.authorEmail}</span>
              <span className="text-xs text-muted-foreground">{item.updatedAt.slice(0, 10)}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {item.templateName ?? item.templateId} · {item.rating} / 5
            </p>
          </div>
          <button
            type="button"
            onClick={() => deleteComment.mutate(item.id)}
            disabled={deleteComment.isPending}
            className="inline-flex items-center gap-1 rounded-full border border-destructive/40 px-3 py-1.5 text-sm font-semibold text-destructive hover:bg-secondary disabled:opacity-40"
          >
            <X className="h-4 w-4" />
            {copy.admin.reviewDelete}
          </button>
        </div>
        {item.comment && <p className="mt-2 whitespace-pre-line text-sm">{item.comment}</p>}
      </article>
    );
  }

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
            Any<span className="text-primary">Constructor</span>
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

        <section className="mt-8 rounded-2xl border bg-card p-5">
          <h2 className="text-xl font-bold">{copy.admin.reviewsTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{copy.admin.reviewsHint}</p>
          {reviewComments.data && reviewComments.data.length === 0 && (
            <p className="mt-4 text-sm text-muted-foreground">{copy.admin.reviewsEmpty}</p>
          )}
          {(reviewComments.data ?? []).length > 0 && (
            <div className="mt-4 space-y-3">
              {(reviewComments.data ?? []).map(renderReviewComment)}
            </div>
          )}
        </section>

        <AdminUsersPanel currentUserId={user.id} copy={userText} />

        {hostingData.isLoading && (
          <p className="mt-8 text-muted-foreground">{hostingText.admin.loading}</p>
        )}
        {hostingData.data && (
          <SettingsForm
            settings={hostingData.data.settings}
            copy={hostingText}
            saving={saveSettings.isPending}
            onSave={(next) => saveSettings.mutate(next)}
          />
        )}

        {hostingData.data && (
          <section className="mt-8 rounded-2xl border bg-card p-5">
            <h2 className="text-xl font-bold">{hostingText.admin.monitorTitle}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{hostingText.admin.monitorHint}</p>
            {hostingData.data.hostings.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">{hostingText.admin.empty}</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">{hostingText.admin.bot}</th>
                      <th className="py-2 pr-3">{hostingText.admin.owner}</th>
                      <th className="py-2 pr-3">{hostingText.admin.status}</th>
                      <th className="py-2 pr-3">{hostingText.admin.mode}</th>
                      <th className="py-2 pr-3">{hostingText.admin.health}</th>
                      <th className="py-2 pr-3">{hostingText.admin.restartsColumn}</th>
                      <th className="py-2">{hostingText.admin.logs}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hostingData.data.hostings.map((row) => (
                      <tr key={row.botId} className="border-t align-top">
                        <td className="py-2 pr-3 font-medium">{row.botName}</td>
                        <td className="py-2 pr-3 text-muted-foreground">{row.userEmail}</td>
                        <td className="py-2 pr-3">{row.status}</td>
                        <td className="py-2 pr-3">{row.mode}</td>
                        <td className="py-2 pr-3">
                          {row.healthOk === null ? "—" : row.healthOk ? "OK" : "FAIL"}
                          {row.healthError ? (
                            <span className="block text-xs text-destructive">
                              {row.healthError}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3">{row.restarts}</td>
                        <td className="py-2">{row.logRows}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h3 className="mt-6 font-semibold">{hostingText.admin.alertsTitle}</h3>
            {hostingData.data.alerts.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">{hostingText.admin.noAlerts}</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {hostingData.data.alerts.map((alert) => (
                  <li key={alert.id} className="flex flex-wrap gap-x-2 border-t py-1.5">
                    <span className="font-medium">{alert.botName}</span>
                    <span className="text-muted-foreground">{alert.kind}</span>
                    <span className="w-full break-words text-muted-foreground">
                      {alert.message}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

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
