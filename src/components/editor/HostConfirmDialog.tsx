import { Rocket } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { HostingState } from "@/lib/hosting";
import type { Translation } from "@/lib/i18n";
import type { VersionHostTarget } from "./VersionsPanel";

type Props = {
  t: Translation;
  hostConfirm: VersionHostTarget | null;
  hostingState: HostingState | undefined;
  onCancel: () => void;
  onConfirm: () => void;
};

export function HostConfirmDialog({ t, hostConfirm, hostingState, onCancel, onConfirm }: Props) {
  return (
    <Dialog
      open={hostConfirm !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.editor.versions.confirmTitle}</DialogTitle>
          <DialogDescription>
            {hostConfirm &&
              ((hostConfirm.versionId ?? null) === (hostingState?.versionId ?? null)
                ? t.editor.versions.confirmRestart(hostConfirm.name)
                : t.editor.versions.confirmSwitch(
                    hostingState?.versionName ?? t.editor.versions.current,
                    hostConfirm.name,
                  ))}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
          >
            {t.editor.cancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            <Rocket className="h-4 w-4" />
            {t.editor.versions.confirm}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
