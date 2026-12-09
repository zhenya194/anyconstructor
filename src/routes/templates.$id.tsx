import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
import { getSessionUser } from "@/lib/auth";
import { createBotFromPublicTemplate } from "@/lib/bots";
import { getPublicTemplateDetails } from "@/lib/user-templates";
import { builtinTemplateRef, marketplaceTemplatePlatforms } from "@/lib/templates";
import { PlatformBadges, PlatformPicker } from "@/components/PlatformPicker";
import { getBlockMeta, getInitMeta, getTriggerMeta } from "@/components/editor/meta";
import { SiteHeader } from "@/components/SiteHeader";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import type { BlockType, Platform } from "@/lib/flow";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/templates/$id")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // Resolve the session before the first render: otherwise the header briefly
  // shows «Sign in» to a signed-in visitor before a client effect flips it.
  beforeLoad: async () => ({ user: await getSessionUser().catch(() => null) }),
  component: TemplatePage,
});

function TemplatePage() {
  const { id } = Route.useParams();
  const { t } = useTranslation();
  const ref = builtinTemplateRef(id);
  const meta = ref ? t.dashboard.templates[ref.template] : null;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = Route.useRouteContext();
  const signedIn = !!user;
  const [creating, setCreating] = useState(false);
  const [botName, setBotName] = useState("");
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | null>(null);
  const platforms = marketplaceTemplatePlatforms(id);

  const BLOCK_META = getBlockMeta(t);
  const INIT_META = getInitMeta(t);
  const TRIGGER_META = getTriggerMeta(t);
  const blockLabel = (type: BlockType) => BLOCK_META.find((m) => m.type === type)?.label ?? type;

  // The page previews the Telegram layout until the user picks a platform.
  const previewPlatform = selectedPlatform ?? "telegram";
  const template = useQuery({
    queryKey: ["public-template", id, previewPlatform],
    queryFn: () => getPublicTemplateDetails({ data: { id, platform: previewPlatform } }),
  });

  const create = useMutation({
    mutationFn: async () =>
      createBotFromPublicTemplate({
        data: { name: botName.trim(), templateId: id, platform: selectedPlatform! },
      }),
    onSuccess: (created) => {
      toast.success(t.marketplace.created);
      qc.invalidateQueries({ queryKey: ["bots"] });
      setCreating(false);
      setBotName("");
      const { id: botId } = created as { id: string };
      navigate({ to: "/bots/$id", params: { id: botId } });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  function openUseTemplate(name: string) {
    if (!signedIn) {
      navigate({ to: "/auth" });
      return;
    }
    setBotName(name);
    // Both Telegram and Discord fit every template, so the choice is explicit.
    setSelectedPlatform(null);
    setCreating(true);
  }

  const data = template.data;
  const title = meta?.name ?? data?.name ?? "";
  const description = meta?.desc ?? data?.description ?? "";

  return (
    <div className="min-h-screen">
      <SiteHeader signedIn={signedIn} />

      <main className="mx-auto max-w-4xl px-6 py-12">
        <Link
          to="/marketplace"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.marketplace.backToMarketplace}
        </Link>

        {template.isLoading && (
          <p className="mt-8 text-muted-foreground">{t.marketplace.loading}</p>
        )}

        {!template.isLoading && !data && (
          <div className="mt-8 rounded-2xl border border-dashed p-10 text-center">
            <p className="text-lg font-semibold">{t.marketplace.templateNotFound}</p>
            <Link
              to="/marketplace"
              className="mt-3 inline-block text-sm font-semibold text-primary"
            >
              {t.marketplace.backToMarketplace}
            </Link>
          </div>
        )}

        {data && (
          <>
            <header className="mt-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-3xl font-bold md:text-4xl">{title}</h1>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                    <PlatformBadges platforms={platforms} />
                    <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                      {t.marketplace.free}
                    </span>
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">
                      {t.marketplace.publicLabel}
                    </span>
                    <span className="text-muted-foreground">
                      · {t.marketplace.commands(data.outline.commands.length)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openUseTemplate(title)}
                  className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
                >
                  {t.marketplace.useTemplate}
                </button>
              </div>
            </header>

            <section className="mt-8 rounded-2xl border bg-card p-6">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {t.marketplace.description}
              </h2>
              {description ? (
                <p className="mt-2 whitespace-pre-line">{description}</p>
              ) : (
                <p className="mt-2 text-muted-foreground">{t.marketplace.noDescription}</p>
              )}
            </section>

            {data.features.length > 0 && (
              <section className="mt-6 rounded-2xl border bg-card p-6">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  {t.marketplace.features}
                </h2>
                <ul className="mt-3 space-y-2">
                  {data.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="mt-8">
              <h2 className="text-xl font-bold">{t.marketplace.commandsTitle}</h2>
              {data.outline.commands.length === 0 ? (
                <p className="mt-3 text-muted-foreground">{t.marketplace.noBlocks}</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.outline.commands.map((command, index) => (
                    <div key={index} className="rounded-2xl border bg-card p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                          {TRIGGER_META.find((m) => m.trigger === command.trigger)?.label ??
                            command.trigger}
                        </span>
                        <span className="font-mono text-sm font-semibold">
                          {command.trigger === "command" ? `/${command.name}` : command.name}
                        </span>
                      </div>
                      {command.description && (
                        <p className="mt-2 text-sm text-muted-foreground">{command.description}</p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {command.blocks.length === 0 ? (
                          <span className="text-xs text-muted-foreground">
                            {t.marketplace.noBlocks}
                          </span>
                        ) : (
                          command.blocks.map((type, blockIndex) => (
                            <span
                              key={`${type}-${blockIndex}`}
                              className="rounded-md border bg-background px-2 py-0.5 text-xs"
                            >
                              {blockLabel(type)}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {data.outline.init.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xl font-bold">{t.marketplace.initTitle}</h2>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.outline.init.map((type, index) => (
                    <span
                      key={`${type}-${index}`}
                      className="rounded-md border bg-card px-2 py-0.5 text-xs"
                    >
                      {INIT_META.find((m) => m.type === type)?.label ?? type}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {data.outline.standalone.length > 0 && (
              <section className="mt-8">
                <h2 className="text-xl font-bold">{t.marketplace.blocksTitle}</h2>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.outline.standalone.map((type, index) => (
                    <span
                      key={`${type}-${index}`}
                      className="rounded-md border bg-card px-2 py-0.5 text-xs"
                    >
                      {blockLabel(type)}
                    </span>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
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
          <label htmlFor="template-bot-name" className="text-sm font-semibold">
            {t.dashboard.botNamePlaceholder}
          </label>
          <input
            id="template-bot-name"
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
              onClick={() => setCreating(false)}
              className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
            >
              {t.editor.cancel}
            </button>
            <button
              type="button"
              onClick={() => selectedPlatform && create.mutate()}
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
