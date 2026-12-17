import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TemplateVisibility } from "@/lib/user-templates";
import type { Translation } from "@/lib/i18n";
import type { reviewCopy } from "@/lib/i18n/review-copy";
import { MAX_TEMPLATE_DESCRIPTION, type templateOutline } from "@/lib/templates";
import type { TriggerKind } from "@/lib/flow";
import { getBlockMeta, getInitMeta, getTriggerMeta } from "./meta";

type Props = {
  t: Translation;
  review: ReturnType<typeof reviewCopy>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canPublish: boolean;
  templateName: string;
  setTemplateName: (value: string) => void;
  templateDescription: string;
  setTemplateDescription: (value: string) => void;
  templateFeatures: string;
  setTemplateFeatures: (value: string) => void;
  templateVisibility: TemplateVisibility;
  setTemplateVisibility: (value: TemplateVisibility) => void;
  templatePreview: ReturnType<typeof templateOutline>;
  savingTemplate: boolean;
  onSaveTemplate: () => void;
};

export function TemplateDialog({
  t,
  review,
  open,
  onOpenChange,
  canPublish,
  templateName,
  setTemplateName,
  templateDescription,
  setTemplateDescription,
  templateFeatures,
  setTemplateFeatures,
  templateVisibility,
  setTemplateVisibility,
  templatePreview,
  savingTemplate,
  onSaveTemplate,
}: Props) {
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);
  const triggerMeta = (tr: TriggerKind) => TRIGGER_META.find((m) => m.trigger === tr)!;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.editor.saveAsTemplate}</DialogTitle>
          <DialogDescription>{t.editor.templateNameHint}</DialogDescription>
        </DialogHeader>
        <label htmlFor="template-name" className="text-sm font-semibold">
          {t.editor.templateName}
        </label>
        <input
          id="template-name"
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
          placeholder={t.editor.templateNamePlaceholder}
          maxLength={80}
          autoFocus
          className="rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
        />
        <div className="space-y-1.5">
          <label htmlFor="template-description" className="text-sm font-semibold">
            {t.editor.templateDescription}
          </label>
          <textarea
            id="template-description"
            value={templateDescription}
            onChange={(e) => setTemplateDescription(e.target.value)}
            placeholder={t.editor.templateDescriptionPlaceholder}
            maxLength={MAX_TEMPLATE_DESCRIPTION}
            rows={3}
            className="w-full resize-none rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="template-features" className="text-sm font-semibold">
            {t.editor.templateFeatures}
          </label>
          <textarea
            id="template-features"
            value={templateFeatures}
            onChange={(e) => setTemplateFeatures(e.target.value)}
            placeholder={t.editor.templateFeaturesPlaceholder}
            rows={3}
            className="w-full resize-none rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
          />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t.editor.templateVisibility}</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "private", label: t.editor.templatePrivate },
                ...(canPublish ? [{ id: "public" as const, label: t.editor.templatePublic }] : []),
              ] as const
            ).map((option) => (
              <button
                type="button"
                key={option.id}
                onClick={() => setTemplateVisibility(option.id)}
                aria-pressed={templateVisibility === option.id}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                  templateVisibility === option.id
                    ? "border-primary bg-primary/5 text-primary"
                    : "bg-background text-muted-foreground hover:bg-secondary"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {templateVisibility === "public"
              ? t.editor.templatePublicHint
              : t.editor.templatePrivateHint}
          </p>
          {templateVisibility === "public" && (
            <p className="text-xs text-muted-foreground">{review.reviewNote}</p>
          )}
        </div>
        <div className="space-y-2">
          <div>
            <p className="text-sm font-semibold">{t.editor.templateAutoOutline}</p>
            <p className="text-xs text-muted-foreground">{t.editor.templateAutoOutlineHint}</p>
          </div>
          <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border bg-muted/40 p-3">
            {templatePreview.commands.length === 0 &&
              templatePreview.init.length === 0 &&
              templatePreview.standalone.length === 0 && (
                <p className="text-xs text-muted-foreground">{t.marketplace.noBlocks}</p>
              )}
            {templatePreview.commands.map((command, index) => (
              <div key={index} className="text-xs">
                <p className="font-semibold">
                  {triggerMeta(command.trigger).label}: {command.name || "—"}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {command.blocks.length === 0
                    ? t.marketplace.noBlocks
                    : command.blocks
                        .map((type) => BLOCK_META.find((m) => m.type === type)?.label ?? type)
                        .join(" · ")}
                </p>
              </div>
            ))}
            {templatePreview.init.length > 0 && (
              <div className="text-xs">
                <p className="font-semibold">{t.marketplace.initTitle}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {templatePreview.init
                    .map((type) => INIT_META.find((m) => m.type === type)?.label ?? type)
                    .join(" · ")}
                </p>
              </div>
            )}
            {templatePreview.standalone.length > 0 && (
              <div className="text-xs">
                <p className="font-semibold">{t.marketplace.blocksTitle}</p>
                <p className="mt-0.5 text-muted-foreground">
                  {templatePreview.standalone
                    .map((type) => BLOCK_META.find((m) => m.type === type)?.label ?? type)
                    .join(" · ")}
                </p>
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
          >
            {t.editor.cancel}
          </button>
          <button
            type="button"
            onClick={onSaveTemplate}
            disabled={savingTemplate || !templateName.trim()}
            className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {savingTemplate ? t.editor.saving : t.editor.saveTemplate}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
