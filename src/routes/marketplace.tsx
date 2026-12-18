import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { toast } from "sonner";
import { getSessionUser } from "@/lib/auth";
import { createBotFromPublicTemplate } from "@/lib/bots";
import {
  listMarketplaceTemplates,
  saveMarketplaceTemplate,
  type SavedTemplate,
} from "@/lib/user-templates";
import {
  TEMPLATE_CATEGORIES,
  builtinTemplateRef,
  marketplaceTemplateCategory,
  marketplaceTemplatePlatforms,
  sortMarketplaceTemplates,
  type MarketplaceSort,
  type TemplateCategory,
} from "@/lib/templates";
import { PlatformBadges, PlatformPicker } from "@/components/PlatformPicker";
import { StarRating } from "@/components/TemplateRating";
import { SlidingTabs } from "@/components/SlidingTabs";
import { SiteHeader } from "@/components/SiteHeader";
import type { Platform } from "@/lib/flow";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/marketplace")({
  head: () => ({
    meta: [
      { title: "Marketplace — AnyConstructor" },
      { property: "og:title", content: "Marketplace — AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Resolve the session before the first render: otherwise the header briefly
  // shows «Sign in» to a signed-in visitor before a client effect flips it.
  beforeLoad: async () => ({ user: await getSessionUser().catch(() => null) }),
  component: Marketplace,
});

type PlatformFilter = "all" | "telegram" | "discord";
type CategoryFilter = "all" | TemplateCategory;

function Marketplace() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = Route.useRouteContext();
  const signedIn = !!user;
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState<PlatformFilter>("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sort, setSort] = useState<MarketplaceSort>("default");
  const [selected, setSelected] = useState<SavedTemplate | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | null>(null);
  const [botName, setBotName] = useState("");

  const templates = useQuery({
    queryKey: ["marketplace-templates"],
    queryFn: () => listMarketplaceTemplates(),
  });

  const create = useMutation({
    mutationFn: async ({ template, platform }: { template: SavedTemplate; platform: Platform }) =>
      createBotFromPublicTemplate({
        data: { name: botName.trim(), templateId: template.id, platform },
      }),
    onSuccess: (created) => {
      toast.success(t.marketplace.created);
      qc.invalidateQueries({ queryKey: ["bots"] });
      setSelected(null);
      setBotName("");
      const { id } = created as { id: string };
      navigate({ to: "/bots/$id", params: { id } });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const saveTemplate = useMutation({
    mutationFn: (template: SavedTemplate) =>
      saveMarketplaceTemplate({
        data: {
          templateId: template.id,
          name: template.name,
          description: template.description,
          features: [],
        },
      }),
    onSuccess: () => {
      toast.success(t.marketplace.templateSaved);
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function saveToDashboard(template: SavedTemplate) {
    if (!signedIn) {
      navigate({ to: "/auth" });
      return;
    }
    saveTemplate.mutate(template);
  }

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    // Built-in templates are localized client-side; both the card and the search use the shown name.
    const list = (templates.data ?? []).map((template) => {
      const ref = builtinTemplateRef(template.id);
      const meta = ref ? t.dashboard.templates[ref.template] : null;
      return {
        ...template,
        name: meta?.name ?? template.name,
        description: meta?.desc ?? template.description,
        platforms: marketplaceTemplatePlatforms(template.id),
        category: marketplaceTemplateCategory(template.id),
      };
    });
    const filtered = list.filter((template) => {
      const matchesQuery =
        query === "" ||
        template.name.toLowerCase().includes(query) ||
        (template.description ?? "").toLowerCase().includes(query);
      const matchesPlatform = platform === "all" || template.platforms.includes(platform);
      const matchesCategory = category === "all" || template.category === category;
      return matchesQuery && matchesPlatform && matchesCategory;
    });
    return sortMarketplaceTemplates(filtered, sort);
  }, [templates.data, search, platform, category, sort, t.dashboard.templates]);

  function openTemplate(template: SavedTemplate) {
    if (!signedIn) {
      navigate({ to: "/auth" });
      return;
    }
    setBotName(template.name);
    // Both platforms fit every marketplace entry, so the user must pick one.
    const targets = marketplaceTemplatePlatforms(template.id);
    setSelectedPlatform(targets.length === 1 ? targets[0]! : null);
    setSelected(template);
  }

  return (
    <div className="min-h-screen">
      <SiteHeader signedIn={signedIn} />

      <main className="mx-auto max-w-6xl px-6 py-12">
        <h1 className="text-3xl font-bold md:text-4xl">{t.marketplace.title}</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">{t.marketplace.subtitle}</p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.marketplace.searchPlaceholder}
              className="w-full rounded-xl border bg-background py-2.5 pl-10 pr-9 text-sm outline-none transition-colors focus:border-primary"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <SlidingTabs
            className="shrink-0 bg-card"
            items={[
              { id: "all", label: t.marketplace.filterAll },
              { id: "telegram", label: "Telegram" },
              { id: "discord", label: "Discord" },
            ]}
            value={platform}
            onChange={setPlatform}
            ariaLabel={t.marketplace.platformLabel}
          />
        </div>

        <div className="mt-3 overflow-x-auto pb-1">
          <SlidingTabs
            className="w-max bg-card"
            items={[
              { id: "all", label: t.marketplace.filterAll },
              ...TEMPLATE_CATEGORIES.map((id) => ({
                id,
                label: t.marketplace.categories[id],
              })),
            ]}
            value={category}
            onChange={setCategory}
            ariaLabel={t.marketplace.categoryLabel}
          />
        </div>

        <div className="mt-3 overflow-x-auto pb-1">
          <SlidingTabs
            className="w-max bg-card"
            items={[
              { id: "default", label: t.marketplace.sortDefault },
              { id: "rating", label: t.marketplace.sortRating },
              { id: "newest", label: t.marketplace.sortNewest },
            ]}
            value={sort}
            onChange={setSort}
            ariaLabel={t.marketplace.sortLabel}
          />
        </div>

        <div className="mt-8">
          {templates.isLoading && <p className="text-muted-foreground">{t.marketplace.loading}</p>}
          {!templates.isLoading && (templates.data ?? []).length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              {t.marketplace.empty}
            </div>
          )}
          {!templates.isLoading && (templates.data ?? []).length > 0 && visible.length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center">
              <Search className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
              <p className="text-muted-foreground">{t.marketplace.noResults}</p>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((template) => (
              <div key={template.id} className="flex flex-col rounded-2xl border bg-card p-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold">
                    <Link
                      to="/templates/$id"
                      params={{ id: template.id }}
                      className="hover:text-primary hover:underline"
                    >
                      {template.name}
                    </Link>
                  </h2>
                  <span className="shrink-0 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    {t.marketplace.free}
                  </span>
                </div>
                {template.description && (
                  <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                    {template.description}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                  <PlatformBadges platforms={template.platforms} />
                  <span className="rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
                    {t.marketplace.categories[template.category]}
                  </span>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">
                    {t.marketplace.publicLabel}
                  </span>
                  <span className="text-muted-foreground">
                    · {t.marketplace.commands(template.commandCount)}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-xs">
                  {template.ratingCount > 0 ? (
                    <>
                      <StarRating value={template.rating} label={t.marketplace.ratingAria} />
                      <span className="font-semibold">{template.rating.toFixed(1)}</span>
                      <span className="text-muted-foreground">
                        · {t.marketplace.reviewsCount(template.ratingCount)}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{t.marketplace.noRatings}</span>
                  )}
                </div>
                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => openTemplate(template)}
                    className="flex-1 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
                  >
                    {t.marketplace.useTemplate}
                  </button>
                  <button
                    type="button"
                    onClick={() => saveToDashboard(template)}
                    disabled={saveTemplate.isPending && saveTemplate.variables?.id === template.id}
                    className="shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                  >
                    {t.marketplace.saveTemplate}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            setBotName("");
            setSelectedPlatform(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.marketplace.createFromTemplate}</DialogTitle>
            <DialogDescription>{t.marketplace.createHint}</DialogDescription>
          </DialogHeader>
          <label htmlFor="marketplace-bot-name" className="text-sm font-semibold">
            {t.dashboard.botNamePlaceholder}
          </label>
          <input
            id="marketplace-bot-name"
            value={botName}
            onChange={(e) => setBotName(e.target.value)}
            placeholder={t.dashboard.botNamePlaceholder}
            maxLength={80}
            autoFocus
            className="rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
          />
          <PlatformPicker
            label={t.marketplace.platformLabel}
            value={selectedPlatform}
            onChange={setSelectedPlatform}
          />
          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              {t.editor.cancel}
            </button>
            <button
              type="button"
              onClick={() =>
                selected &&
                selectedPlatform &&
                create.mutate({ template: selected, platform: selectedPlatform })
              }
              disabled={create.isPending || !botName.trim() || !selectedPlatform}
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {create.isPending ? t.marketplace.creating : t.marketplace.create}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
