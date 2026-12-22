import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, Star } from "lucide-react";
import { toast } from "sonner";
import { getSessionUser } from "@/lib/auth";
import { createBotFromPublicTemplate } from "@/lib/bots";
import {
  MAX_REVIEW_COMMENT,
  deleteTemplateReview,
  getPublicTemplateDetails,
  listTemplateReviews,
  submitTemplateReview,
} from "@/lib/user-templates";
import { builtinTemplateRef, marketplaceTemplatePlatforms } from "@/lib/templates";
import { PlatformBadges, PlatformPicker } from "@/components/PlatformPicker";
import { StarRating } from "@/components/TemplateRating";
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

  const reviews = useQuery({
    queryKey: ["template-reviews", id],
    queryFn: () => listTemplateReviews({ data: { templateId: id } }),
    enabled: !!data,
  });
  const mine = reviews.data?.reviews.find((review) => review.mine) ?? null;
  const mineRating = mine?.rating;
  const mineComment = mine?.comment;
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");

  useEffect(() => {
    setRating(mineRating ?? 0);
    setComment(mineComment ?? "");
  }, [mineRating, mineComment]);

  const saveReview = useMutation({
    mutationFn: () => submitTemplateReview({ data: { templateId: id, rating, comment } }),
    onSuccess: () => {
      toast.success(t.marketplace.reviewSaved);
      qc.invalidateQueries({ queryKey: ["template-reviews", id] });
      qc.invalidateQueries({ queryKey: ["marketplace-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

  const removeReview = useMutation({
    mutationFn: () => deleteTemplateReview({ data: { templateId: id } }),
    onSuccess: () => {
      toast.success(t.marketplace.reviewDeleted);
      setRating(0);
      setComment("");
      qc.invalidateQueries({ queryKey: ["template-reviews", id] });
      qc.invalidateQueries({ queryKey: ["marketplace-templates"] });
    },
    onError: (e) => toast.error(localizeServerError(e, t)),
  });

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
                  {data.author && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t.marketplace.authorBy(data.author)}
                    </p>
                  )}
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

            <section className="mt-8 rounded-2xl border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">{t.marketplace.reviewsTitle}</h2>
                {reviews.data && reviews.data.count > 0 && (
                  <div className="flex items-center gap-2 text-sm">
                    <StarRating value={reviews.data.average} label={t.marketplace.ratingAria} />
                    <span className="font-semibold">{reviews.data.average.toFixed(1)}</span>
                    <span className="text-muted-foreground">
                      · {t.marketplace.reviewsCount(reviews.data.count)}
                    </span>
                  </div>
                )}
              </div>

              {signedIn ? (
                <form
                  className="mt-4 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (rating > 0) saveReview.mutate();
                  }}
                >
                  <div>
                    <span className="text-sm font-semibold">{t.marketplace.yourRating}</span>
                    <div className="mt-1 flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          aria-label={`${star} / 5`}
                          aria-pressed={rating === star}
                          onClick={() => setRating(star)}
                          className="rounded p-0.5"
                        >
                          <Star
                            aria-hidden="true"
                            className={`h-6 w-6 ${
                              star <= rating
                                ? "fill-amber-400 text-amber-400"
                                : "text-muted-foreground/40"
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="template-review-comment" className="text-sm font-semibold">
                      {t.marketplace.reviewCommentLabel}
                    </label>
                    <textarea
                      id="template-review-comment"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      maxLength={MAX_REVIEW_COMMENT}
                      rows={3}
                      placeholder={t.marketplace.reviewCommentPlaceholder}
                      className="mt-1 w-full rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={rating === 0 || saveReview.isPending}
                      className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {saveReview.isPending
                        ? t.marketplace.loading
                        : mine
                          ? t.marketplace.updateReview
                          : t.marketplace.submitReview}
                    </button>
                    {mine && (
                      <button
                        type="button"
                        onClick={() => removeReview.mutate()}
                        disabled={removeReview.isPending}
                        className="rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                      >
                        {t.marketplace.deleteReview}
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  {t.marketplace.signInToReview}{" "}
                  <Link to="/auth" className="font-semibold text-primary hover:underline">
                    {t.landing.signIn}
                  </Link>
                </p>
              )}

              <div className="mt-6 space-y-3">
                {reviews.data && reviews.data.reviews.length === 0 && (
                  <p className="text-sm text-muted-foreground">{t.marketplace.reviewsEmpty}</p>
                )}
                {(reviews.data?.reviews ?? []).map((review, index) => (
                  <article key={index} className="rounded-xl border bg-background p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">
                        {review.authorName || t.marketplace.anonymousAuthor}
                      </span>
                      <StarRating value={review.rating} label={t.marketplace.ratingAria} />
                      <span className="text-xs text-muted-foreground">
                        {review.updatedAt.slice(0, 10)}
                      </span>
                    </div>
                    {review.comment && (
                      <p className="mt-2 whitespace-pre-line text-sm">{review.comment}</p>
                    )}
                  </article>
                ))}
              </div>
            </section>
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
