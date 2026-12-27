import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo, type FormEvent } from "react";
import { Check, ChevronDown, Pencil, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { signOut } from "@/lib/auth";
import { createBot, deleteBot, listBots, renameBot } from "@/lib/bots";
import { countProjects, filterProjects, type Project, type ProjectFilter } from "@/lib/projects";
import {
  deleteUserTemplate,
  listUserTemplates,
  updateUserTemplate,
  type TemplateVisibility,
} from "@/lib/user-templates";
import { MAX_TEMPLATE_DESCRIPTION, TEMPLATE_IDS, type TemplateChoice } from "@/lib/templates";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { MarketplaceLink } from "@/components/MarketplaceLink";
import { PlatformBadges } from "@/components/PlatformPicker";
import { SlidingTabs } from "@/components/SlidingTabs";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { reviewCopy } from "@/lib/i18n/review-copy";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { t, locale } = useTranslation();
  const review = reviewCopy(locale);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"telegram" | "discord">("telegram");
  const [template, setTemplate] = useState<TemplateChoice>("empty");
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingKind, setRenamingKind] = useState<Project["kind"]>("telegram");
  const [renameValue, setRenameValue] = useState("");
  const [templatesOpen, setTemplatesOpen] = useState(true);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [editTemplateName, setEditTemplateName] = useState("");
  const [editTemplateDescription, setEditTemplateDescription] = useState("");
  const [editTemplateVisibility, setEditTemplateVisibility] =
    useState<TemplateVisibility>("private");

  const bots = useQuery({
    queryKey: ["bots"],
    queryFn: () => listBots(),
  });

  const create = useMutation({
    mutationFn: async () => {
      await createBot({ data: { name: name.trim(), platform: kind, template, locale } });
    },
    onSuccess: () => {
      setName("");
      toast.success(t.dashboard.botCreated);
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const remove = useMutation({
    mutationFn: async (project: Project) => {
      await deleteBot({ data: { id: project.id } });
      return project;
    },
    onSuccess: () => {
      toast.success(t.dashboard.botDeleted);
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const rename = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string; kind: Project["kind"] }) => {
      await renameBot({ data: { id, name } });
    },
    onSuccess: () => {
      toast.success(t.dashboard.botRenamed);
      setRenamingId(null);
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function startRename(project: Project) {
    setRenamingId(project.id);
    setRenamingKind(project.kind);
    setRenameValue(project.name);
  }

  function submitRename(e: FormEvent) {
    e.preventDefault();
    if (!renamingId || !renameValue.trim()) return;
    rename.mutate({ id: renamingId, name: renameValue.trim(), kind: renamingKind });
  }

  const savedTemplates = useQuery({
    queryKey: ["user-templates"],
    queryFn: () => listUserTemplates(),
  });

  const removeTemplate = useMutation({
    mutationFn: (templateId: string) => deleteUserTemplate({ data: { id: templateId } }),
    onSuccess: (_result, templateId) => {
      toast.success(t.dashboard.templateDeleted);
      // The selection falls back to the default empty template when the chosen one is gone.
      setTemplate((current) => (current === `custom:${templateId}` ? "empty" : current));
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const updateTemplate = useMutation({
    mutationFn: (vars: {
      id: string;
      name: string;
      description: string;
      visibility: TemplateVisibility;
    }) =>
      updateUserTemplate({
        data: {
          id: vars.id,
          name: vars.name,
          description: vars.description,
          visibility: vars.visibility,
        },
      }),
    onSuccess: () => {
      toast.success(t.dashboard.templateUpdated);
      setEditingTemplateId(null);
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function startEditTemplate(tpl: {
    id: string;
    name: string;
    description: string;
    visibility: TemplateVisibility;
  }) {
    setEditingTemplateId(tpl.id);
    setEditTemplateName(tpl.name);
    setEditTemplateDescription(tpl.description);
    setEditTemplateVisibility(tpl.visibility);
  }

  function submitEditTemplate(e: FormEvent) {
    e.preventDefault();
    if (!editingTemplateId || !editTemplateName.trim()) return;
    updateTemplate.mutate({
      id: editingTemplateId,
      name: editTemplateName.trim(),
      description: editTemplateDescription.trim(),
      visibility: editTemplateVisibility,
    });
  }

  async function signOutUser() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (create.isPending) return;
    if (name.trim()) create.mutate();
  }

  const botList = useMemo(() => bots.data ?? [], [bots.data]);
  const projects = useMemo<Project[]>(() => {
    return botList
      .map((bot) => ({
        id: bot.id,
        name: bot.name,
        created_at: bot.created_at,
        kind: bot.platform === "discord" ? ("discord" as const) : ("telegram" as const),
        role: bot.role ?? ("owner" as const),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [botList]);

  const counts = useMemo(() => countProjects(projects), [projects]);
  const displayName = user.display_name || user.email;

  const filteredList = useMemo(() => {
    return filterProjects(projects, {
      search: searchQuery,
      filter,
    });
  }, [projects, searchQuery, filter]);

  const isFiltered = searchQuery.trim() !== "" || filter !== "all";
  const myTemplates = savedTemplates.data ?? [];
  const isLoading = bots.isLoading;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">
            Any<span className="text-primary">Constructor</span>
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <MarketplaceLink />
            <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
            {user.is_admin && (
              <Link
                to="/admin"
                className="rounded-full bg-primary/10 px-4 py-2 font-semibold text-primary hover:bg-primary/20"
              >
                {review.admin.title}
              </Link>
            )}
            <MailButton />
            <ThemeToggle />
            <Link
              to="/account"
              className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted"
            >
              {t.dashboard.settingsLink}
            </Link>
            <button
              onClick={signOutUser}
              className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted"
            >
              {t.dashboard.signOut}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-bold">{t.dashboard.greeting(displayName)}</h1>
        <p className="mt-2 text-muted-foreground">{t.dashboard.subtitle}</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { id: "all", label: t.dashboard.filterAll, count: counts.all },
            { id: "telegram", label: "Telegram", count: counts.telegram },
            { id: "discord", label: "Discord", count: counts.discord },
          ].map((item) => (
            <div key={item.id} className="rounded-2xl border bg-card p-6 text-left shadow-xs">
              <p className="text-sm text-muted-foreground">{item.label}</p>
              <p className="mt-2 font-display text-4xl font-bold">{item.count}</p>
            </div>
          ))}
        </div>

        <form onSubmit={submit} className="mt-10 rounded-2xl border bg-card p-6">
          <div className="flex flex-col gap-3 md:flex-row">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.dashboard.botNamePlaceholder}
              required
              className="flex-1 rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary"
            />
            <SlidingTabs
              items={[
                { id: "telegram", label: "Telegram", pillClassName: "bg-sky-500" },
                { id: "discord", label: "Discord", pillClassName: "bg-violet-500" },
              ]}
              value={kind}
              onChange={setKind}
              ariaLabel={t.dashboard.botNamePlaceholder}
            />
            <button
              disabled={create.isPending || !name.trim()}
              className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
            >
              {t.dashboard.createBot}
            </button>
          </div>

          <div className="mt-5">
            <p className="text-sm font-semibold">{t.dashboard.templateLabel}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {TEMPLATE_IDS.map((id) => {
                const active = template === id;
                const info = t.dashboard.templates[id];
                return (
                  <button
                    type="button"
                    key={id}
                    onClick={() => setTemplate(id)}
                    aria-pressed={active}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      active ? "border-primary bg-primary/5" : "bg-background hover:bg-secondary"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{info.name}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{info.desc}</span>
                  </button>
                );
              })}
            </div>
            {myTemplates.length > 0 && (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => setTemplatesOpen((open) => !open)}
                  aria-expanded={templatesOpen}
                  className="flex w-full items-center gap-2 text-left text-sm font-semibold"
                >
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                      templatesOpen ? "" : "-rotate-90"
                    }`}
                  />
                  {t.dashboard.myTemplates}
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                    {myTemplates.length}
                  </span>
                </button>
                <div className={`mt-2 grid gap-2 sm:grid-cols-3 ${templatesOpen ? "" : "hidden"}`}>
                  {myTemplates.map((tpl) => {
                    const choice = `custom:${tpl.id}` as const;
                    const active = template === choice;
                    if (editingTemplateId === tpl.id) {
                      return (
                        <form
                          key={tpl.id}
                          onSubmit={submitEditTemplate}
                          className="space-y-2 rounded-xl border border-primary bg-primary/5 p-3 sm:col-span-3"
                        >
                          <div>
                            <label
                              htmlFor={`edit-template-name-${tpl.id}`}
                              className="block text-xs font-semibold"
                            >
                              {t.editor.templateName}
                            </label>
                            <input
                              id={`edit-template-name-${tpl.id}`}
                              autoFocus
                              value={editTemplateName}
                              onChange={(e) => setEditTemplateName(e.target.value)}
                              maxLength={80}
                              className="mt-1 w-full rounded-lg border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-template-description-${tpl.id}`}
                              className="block text-xs font-semibold"
                            >
                              {t.editor.templateDescription}
                            </label>
                            <textarea
                              id={`edit-template-description-${tpl.id}`}
                              value={editTemplateDescription}
                              onChange={(e) => setEditTemplateDescription(e.target.value)}
                              placeholder={t.editor.templateDescriptionPlaceholder}
                              maxLength={MAX_TEMPLATE_DESCRIPTION}
                              rows={2}
                              className="mt-1 w-full resize-none rounded-lg border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary"
                            />
                          </div>
                          <div>
                            <p className="text-xs font-semibold">{t.editor.templateVisibility}</p>
                            <div className="mt-1 grid grid-cols-2 gap-2">
                              {(
                                [
                                  { id: "private", label: t.editor.templatePrivate },
                                  { id: "public", label: t.editor.templatePublic },
                                ] as const
                              ).map((option) => (
                                <button
                                  type="button"
                                  key={option.id}
                                  onClick={() => setEditTemplateVisibility(option.id)}
                                  aria-pressed={editTemplateVisibility === option.id}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    editTemplateVisibility === option.id
                                      ? "border-primary bg-primary/10 text-primary"
                                      : "bg-background text-muted-foreground hover:bg-secondary"
                                  }`}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="submit"
                              disabled={updateTemplate.isPending || !editTemplateName.trim()}
                              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-40"
                            >
                              {t.dashboard.renameSave}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTemplateId(null)}
                              className="rounded-lg border px-3 py-1.5 text-xs font-semibold hover:bg-secondary"
                            >
                              {t.dashboard.renameCancel}
                            </button>
                          </div>
                        </form>
                      );
                    }
                    return (
                      <div
                        key={tpl.id}
                        className={`flex items-start gap-1 rounded-xl border p-3 ${
                          active
                            ? "border-primary bg-primary/5"
                            : "bg-background hover:bg-secondary"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setTemplate(choice)}
                          aria-pressed={active}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-sm font-semibold">{tpl.name}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-medium ${
                                tpl.visibility === "public"
                                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {tpl.visibility === "public"
                                ? t.dashboard.templatePublic
                                : t.dashboard.templatePrivate}
                            </span>
                            {tpl.visibility === "public" && tpl.status !== "approved" && (
                              <span
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-medium ${
                                  tpl.status === "pending"
                                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                    : "bg-destructive/10 text-destructive"
                                }`}
                              >
                                {tpl.status === "pending" ? review.pending : review.rejected}
                              </span>
                            )}
                            <PlatformBadges platforms={["telegram", "discord"]} />
                            <span>{t.dashboard.templateCommands(tpl.commandCount)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          title={t.dashboard.editTemplate}
                          aria-label={t.dashboard.editTemplate}
                          disabled={updateTemplate.isPending}
                          onClick={() => startEditTemplate(tpl)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title={t.dashboard.deleteTemplate}
                          aria-label={t.dashboard.deleteTemplate}
                          disabled={removeTemplate.isPending}
                          onClick={() => {
                            if (window.confirm(t.dashboard.deleteTemplateConfirm)) {
                              removeTemplate.mutate(tpl.id);
                            }
                          }}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-destructive hover:bg-secondary disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </form>

        {projects.length > 0 && (
          <div className="mt-8 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.dashboard.searchPlaceholder}
                  className="w-full rounded-xl border bg-background py-2.5 pl-10 pr-9 text-sm outline-none transition-colors focus:border-primary"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    title={t.dashboard.clearFilters}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <SlidingTabs
                className="shrink-0 bg-card"
                items={[
                  { id: "all", label: t.dashboard.filterAll, count: counts.all },
                  {
                    id: "telegram",
                    label: t.dashboard.filterTelegram,
                    count: counts.telegram,
                    pillClassName: "bg-sky-500",
                  },
                  {
                    id: "discord",
                    label: t.dashboard.filterDiscord,
                    count: counts.discord,
                    pillClassName: "bg-violet-500",
                  },
                ]}
                value={filter}
                onChange={setFilter}
                ariaLabel={t.dashboard.filterAll}
              />
            </div>

            {isFiltered && (
              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span>{t.dashboard.showingBots(filteredList.length, projects.length)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setFilter("all");
                  }}
                  className="font-medium text-primary hover:underline"
                >
                  {t.dashboard.clearFilters}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-6 space-y-3">
          {isLoading && <p className="text-muted-foreground">{t.dashboard.loading}</p>}
          {!isLoading && projects.length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              {t.dashboard.noBots}
            </div>
          )}
          {!isLoading && projects.length > 0 && filteredList.length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center">
              <Search className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
              <p className="text-muted-foreground">{t.dashboard.noResults}</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilter("all");
                }}
                className="mt-4 rounded-xl bg-secondary px-4 py-2 text-sm font-semibold hover:bg-muted"
              >
                {t.dashboard.clearFilters}
              </button>
            </div>
          )}
          {filteredList.map((project) => (
            <div
              key={project.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"
            >
              <div className="flex items-center gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                  {project.name[0]?.toUpperCase()}
                </div>
                <div>
                  {renamingId === project.id ? (
                    <form onSubmit={submitRename} className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        maxLength={80}
                        aria-label={t.dashboard.rename}
                        className="rounded-lg border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        disabled={rename.isPending || !renameValue.trim()}
                        title={t.dashboard.renameSave}
                        aria-label={t.dashboard.renameSave}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-primary hover:bg-secondary disabled:opacity-40"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        title={t.dashboard.renameCancel}
                        aria-label={t.dashboard.renameCancel}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Link
                        to="/bots/$id"
                        params={{ id: project.id }}
                        className="font-semibold hover:text-primary"
                      >
                        {project.name}
                      </Link>
                      {project.role !== "viewer" && (
                        <button
                          type="button"
                          onClick={() => startRename(project)}
                          title={t.dashboard.rename}
                          aria-label={t.dashboard.rename}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${
                        project.kind === "discord"
                          ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                          : "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                      }`}
                    >
                      {project.kind === "discord" ? "Discord" : "Telegram"}
                    </span>
                    {project.role !== "owner" && (
                      <span className="inline-flex items-center rounded-md bg-violet-500/10 px-1.5 py-0.5 text-xs font-medium text-violet-600 dark:text-violet-400">
                        {project.role === "viewer" ? t.collab.roleViewer : t.collab.sharedBadge}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">· {t.dashboard.draft}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  to="/bots/$id"
                  params={{ id: project.id }}
                  className="rounded-full border px-4 py-1.5 text-sm hover:bg-secondary"
                >
                  {t.dashboard.editor}
                </Link>
                {project.role === "owner" && (
                  <button
                    onClick={() => {
                      if (window.confirm(t.dashboard.deleteBotConfirm)) remove.mutate(project);
                    }}
                    className="rounded-full px-3 py-1.5 text-sm text-destructive hover:bg-secondary"
                  >
                    {t.dashboard.delete}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
