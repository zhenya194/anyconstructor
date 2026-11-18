import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo, useRef, useLayoutEffect, type FormEvent } from "react";
import { Search, Trash2, X, Pencil, Check } from "lucide-react";
import { toast } from "sonner";
import { signOut } from "@/lib/auth";
import { createBot, deleteBot, listBots, renameBot } from "@/lib/bots";
import { createScore, deleteScore, listScores, renameScore } from "@/lib/scores";
import { countProjects, filterProjects, type Project, type ProjectFilter } from "@/lib/projects";
import { deleteUserTemplate, listUserTemplates } from "@/lib/user-templates";
import { TEMPLATE_IDS, type TemplateChoice } from "@/lib/templates";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { localizeServerError, useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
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
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"telegram" | "discord" | "score">("telegram");
  const [instrument, setInstrument] = useState<"piano" | "guitar">("piano");
  const [template, setTemplate] = useState<TemplateChoice>("base");
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingKind, setRenamingKind] = useState<Project["kind"]>("telegram");
  const [renameValue, setRenameValue] = useState("");

  const filterRefs = useRef<Partial<Record<ProjectFilter, HTMLButtonElement | null>>>({});
  const [filterPill, setFilterPill] = useState({ left: 0, width: 0 });

  const kindRefs = useRef<Partial<Record<typeof kind, HTMLButtonElement | null>>>({});
  const [kindPill, setKindPill] = useState({ left: 0, width: 0 });

  const bots = useQuery({
    queryKey: ["bots"],
    queryFn: () => listBots(),
  });

  const scores = useQuery({
    queryKey: ["scores"],
    queryFn: () => listScores(),
  });

  const create = useMutation({
    mutationFn: async () => {
      if (kind === "score") {
        const score = await createScore({ data: { name: name.trim(), instrument } });
        return { kind: "score" as const, score };
      }
      await createBot({ data: { name: name.trim(), platform: kind, template } });
      return { kind: "bot" as const };
    },
    onSuccess: (result) => {
      setName("");
      if (result.kind === "score") {
        toast.success(t.scores.created);
        qc.invalidateQueries({ queryKey: ["scores"] });
        navigate({ to: "/scores/$id", params: { id: result.score.id } });
        return;
      }
      toast.success(t.dashboard.botCreated);
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const remove = useMutation({
    mutationFn: async (project: Project) => {
      if (project.kind === "score") {
        await deleteScore({ data: { id: project.id } });
        return project;
      }
      await deleteBot({ data: { id: project.id } });
      return project;
    },
    onSuccess: (project) => {
      toast.success(project.kind === "score" ? t.scores.deleted : t.dashboard.botDeleted);
      if (project.kind === "score") qc.invalidateQueries({ queryKey: ["scores"] });
      else qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const rename = useMutation({
    mutationFn: async ({ id, name, kind }: { id: string; name: string; kind: Project["kind"] }) => {
      if (kind === "score") await renameScore({ data: { id, name } });
      else await renameBot({ data: { id, name } });
      return kind;
    },
    onSuccess: (kind) => {
      toast.success(kind === "score" ? t.scores.renamed : t.dashboard.botRenamed);
      setRenamingId(null);
      if (kind === "score") qc.invalidateQueries({ queryKey: ["scores"] });
      else qc.invalidateQueries({ queryKey: ["bots"] });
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
      // The selection falls back to the base template when the chosen one is gone.
      setTemplate((current) => (current === `custom:${templateId}` ? "base" : current));
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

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
  const scoreList = useMemo(() => scores.data ?? [], [scores.data]);
  const projects = useMemo<Project[]>(() => {
    const botProjects: Project[] = botList.map((bot) => ({
      id: bot.id,
      name: bot.name,
      created_at: bot.created_at,
      kind: bot.platform === "discord" ? "discord" : "telegram",
      role: bot.role ?? "owner",
    }));
    const scoreProjects: Project[] = scoreList.map((score) => ({
      id: score.id,
      name: score.name,
      created_at: score.created_at,
      kind: "score",
      instrument: score.instrument,
      measureCount: score.measureCount,
      role: "owner",
    }));
    return [...botProjects, ...scoreProjects].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
  }, [botList, scoreList]);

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
  const isLoading = bots.isLoading || scores.isLoading;

  // Measure the active filter button so the blue pill can slide to it.
  useLayoutEffect(() => {
    const el = filterRefs.current[filter];
    if (el) setFilterPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [
    filter,
    counts.all,
    counts.telegram,
    counts.discord,
    counts.score,
    t.dashboard.filterAll,
    t.dashboard.filterTelegram,
    t.dashboard.filterDiscord,
    t.scores.filterScores,
  ]);

  // Same sliding pill for the project-type toggle in the create form.
  useLayoutEffect(() => {
    const el = kindRefs.current[kind];
    if (el) setKindPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [kind, t.scores.toggle]);

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">
            Bot<span className="text-primary">Forge</span>
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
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
            { id: "all", label: t.scores.totalProjects, count: counts.all },
            { id: "telegram", label: "Telegram", count: counts.telegram },
            { id: "discord", label: "Discord", count: counts.discord },
            { id: "score", label: t.scores.filterScores, count: counts.score },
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
              placeholder={
                kind === "score" ? t.scores.namePlaceholder : t.dashboard.botNamePlaceholder
              }
              required
              className="flex-1 rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary"
            />
            <div className="relative flex rounded-xl border p-1">
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-1 top-1 z-0 rounded-lg bg-primary shadow-xs transition-all duration-300 ease-out"
                style={{ left: kindPill.left, width: kindPill.width }}
              />
              {(
                [
                  { id: "telegram", label: "Telegram" },
                  { id: "discord", label: "Discord" },
                  { id: "score", label: t.scores.toggle },
                ] as const
              ).map((option) => (
                <button
                  type="button"
                  key={option.id}
                  ref={(el) => {
                    kindRefs.current[option.id] = el;
                  }}
                  onClick={() => setKind(option.id)}
                  className={`relative z-10 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    kind === option.id
                      ? "text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              disabled={create.isPending || !name.trim()}
              className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
            >
              {kind === "score" ? t.scores.create : t.dashboard.createBot}
            </button>
          </div>

          {kind === "score" ? (
            <div className="mt-5">
              <p className="text-sm font-semibold">{t.scores.instrumentLabel}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {(["piano", "guitar"] as const).map((option) => {
                  const active = instrument === option;
                  return (
                    <button
                      type="button"
                      key={option}
                      onClick={() => setInstrument(option)}
                      aria-pressed={active}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        active ? "border-primary bg-primary/5" : "bg-background hover:bg-secondary"
                      }`}
                    >
                      <span className="block text-sm font-semibold">
                        {option === "piano" ? t.scores.piano : t.scores.guitar}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t.scores.instrumentHint}</p>
            </div>
          ) : (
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
                  <p className="text-sm font-semibold">{t.dashboard.myTemplates}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    {myTemplates.map((tpl) => {
                      const choice = `custom:${tpl.id}` as const;
                      const active = template === choice;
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
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {tpl.platform === "discord" ? "Discord" : "Telegram"} ·{" "}
                              {t.dashboard.templateCommands(tpl.commandCount)}
                            </span>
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
          )}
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

              <div className="relative flex shrink-0 rounded-xl border bg-card p-1">
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-1 top-1 z-0 rounded-lg bg-primary shadow-xs transition-all duration-300 ease-out"
                  style={{ left: filterPill.left, width: filterPill.width }}
                />
                {(
                  [
                    { id: "all", label: t.dashboard.filterAll, count: counts.all },
                    { id: "telegram", label: t.dashboard.filterTelegram, count: counts.telegram },
                    { id: "discord", label: t.dashboard.filterDiscord, count: counts.discord },
                    { id: "score", label: t.scores.filterScores, count: counts.score },
                  ] as const
                ).map((f) => {
                  const active = filter === f.id;
                  return (
                    <button
                      type="button"
                      key={f.id}
                      ref={(el) => {
                        filterRefs.current[f.id] = el;
                      }}
                      onClick={() => setFilter(f.id)}
                      className={`relative z-10 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                        active
                          ? "text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{f.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-xs ${
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </div>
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
              {t.scores.noProjects}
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
                      {project.kind === "score" ? (
                        <Link
                          to="/scores/$id"
                          params={{ id: project.id }}
                          className="font-semibold hover:text-primary"
                        >
                          {project.name}
                        </Link>
                      ) : (
                        <Link
                          to="/bots/$id"
                          params={{ id: project.id }}
                          className="font-semibold hover:text-primary"
                        >
                          {project.name}
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => startRename(project)}
                        title={t.dashboard.rename}
                        aria-label={t.dashboard.rename}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${
                        project.kind === "discord"
                          ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                          : project.kind === "score"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                      }`}
                    >
                      {project.kind === "score"
                        ? project.instrument === "guitar"
                          ? t.scores.guitar
                          : t.scores.piano
                        : project.kind === "discord"
                          ? "Discord"
                          : "Telegram"}
                    </span>
                    {project.role === "editor" && (
                      <span className="inline-flex items-center rounded-md bg-violet-500/10 px-1.5 py-0.5 text-xs font-medium text-violet-600 dark:text-violet-400">
                        {t.collab.sharedBadge}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">
                      ·{" "}
                      {project.kind === "score"
                        ? t.scores.measures(project.measureCount ?? 0)
                        : t.dashboard.draft}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {project.kind === "score" ? (
                  <Link
                    to="/scores/$id"
                    params={{ id: project.id }}
                    className="rounded-full border px-4 py-1.5 text-sm hover:bg-secondary"
                  >
                    {t.scores.open}
                  </Link>
                ) : (
                  <Link
                    to="/bots/$id"
                    params={{ id: project.id }}
                    className="rounded-full border px-4 py-1.5 text-sm hover:bg-secondary"
                  >
                    {t.dashboard.editor}
                  </Link>
                )}
                {project.role !== "editor" && (
                  <button
                    onClick={() => {
                      const message =
                        project.kind === "score"
                          ? t.scores.deleteConfirm
                          : t.dashboard.deleteBotConfirm;
                      if (window.confirm(message)) remove.mutate(project);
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
