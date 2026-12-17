import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CodeStyle } from "@/lib/bots";
import type { Translation } from "@/lib/i18n";

type Props = {
  t: Translation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  downloadStyle: CodeStyle;
  setDownloadStyle: (style: CodeStyle) => void;
  flowSecretCount: number;
  canManageSecrets: boolean;
  includeSecrets: boolean;
  setIncludeSecrets: (value: boolean) => void;
  downloading: boolean;
  onDownloadCode: () => void;
};

export function DownloadDialog({
  t,
  open,
  onOpenChange,
  downloadStyle,
  setDownloadStyle,
  flowSecretCount,
  canManageSecrets,
  includeSecrets,
  setIncludeSecrets,
  downloading,
  onDownloadCode,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.editor.downloadTitle}</DialogTitle>
        </DialogHeader>
        <p className="text-sm font-semibold">{t.editor.codeStyle}</p>
        <div className="flex flex-wrap gap-2">
          {(["single", "multi"] as const).map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => setDownloadStyle(style)}
              className={
                downloadStyle === style
                  ? "rounded-full border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
                  : "rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
              }
            >
              {style === "single" ? t.editor.singleFile : t.editor.multiFile}
            </button>
          ))}
        </div>
        {flowSecretCount > 0 ? (
          canManageSecrets ? (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs">
              <input
                type="checkbox"
                className="accent-primary mt-0.5"
                checked={includeSecrets}
                onChange={(e) => setIncludeSecrets(e.target.checked)}
              />
              <span>
                <span className="font-semibold">{t.editor.includeSecrets}</span>
                <span className="mt-0.5 block leading-snug text-muted-foreground">
                  {t.editor.includeSecretsHint}
                </span>
              </span>
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">{t.editor.secrets.ownerOnly}</p>
          )
        ) : (
          <p className="text-xs text-muted-foreground">{t.editor.noSecretsInFlow}</p>
        )}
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
            onClick={onDownloadCode}
            disabled={downloading}
            className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading ? t.editor.downloading : t.editor.downloadCode}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
