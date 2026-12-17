import { Loader2, Rocket, Square } from "lucide-react";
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
import type { hostingCopy } from "@/lib/i18n/hosting-copy";
import type { VersionHostTarget } from "./VersionsPanel";

type Props = {
  t: Translation;
  hostingText: ReturnType<typeof hostingCopy>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hostTarget: VersionHostTarget | null;
  setHostTarget: (target: VersionHostTarget | null) => void;
  tokenInputVisible: boolean;
  hostingToken: string;
  setHostingToken: (value: string) => void;
  tokenEditing: boolean;
  setTokenEditing: (updater: (value: boolean) => boolean) => void;
  isDiscord: boolean;
  hostingMode: "polling" | "webhook";
  setHostingMode: (mode: "polling" | "webhook") => void;
  hostingState: HostingState | undefined;
  hostingStatusLabel: string;
  hostingActive: boolean;
  hostingBusy: boolean;
  canHost: boolean;
  onStopHostedBot: () => void;
  onHostBot: () => void;
};

export function HostingDialog({
  t,
  hostingText,
  open,
  onOpenChange,
  hostTarget,
  setHostTarget,
  tokenInputVisible,
  hostingToken,
  setHostingToken,
  tokenEditing,
  setTokenEditing,
  isDiscord,
  hostingMode,
  setHostingMode,
  hostingState,
  hostingStatusLabel,
  hostingActive,
  hostingBusy,
  canHost,
  onStopHostedBot,
  onHostBot,
}: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          // A discarded token edit or version choice must not leak into the next start.
          setTokenEditing(() => false);
          setHostingToken("");
          setHostTarget(null);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.editor.hosting.title}</DialogTitle>
          <DialogDescription>{t.editor.hosting.hint}</DialogDescription>
        </DialogHeader>
        {hostTarget && (
          <p className="text-sm font-semibold text-primary">
            {t.editor.versions.hostingVersion(
              hostTarget.versionId ? hostTarget.name : t.editor.versions.current,
            )}
          </p>
        )}
        {tokenInputVisible && (
          <label className="block text-sm font-semibold">
            {t.editor.hosting.tokenLabel}
            <input
              type="password"
              autoComplete="off"
              value={hostingToken}
              onChange={(e) => setHostingToken(e.target.value)}
              placeholder={t.editor.hosting.tokenPlaceholder}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-normal outline-none focus:border-primary"
            />
          </label>
        )}
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {hostingState?.tokenConfigured
              ? t.editor.hosting.tokenConfigured(hostingState.tokenName)
              : t.editor.hosting.tokenRequired}
          </p>
          {hostingState?.tokenConfigured && (
            <button
              type="button"
              onClick={() => {
                setTokenEditing((v) => !v);
                setHostingToken("");
              }}
              className="shrink-0 rounded-full border px-3 py-1 text-xs font-semibold hover:bg-secondary"
            >
              {tokenEditing ? t.editor.cancel : t.editor.hosting.changeToken}
            </button>
          )}
        </div>
        {!isDiscord && (
          <div className="rounded-xl border p-3 text-xs">
            <p className="font-semibold">{hostingText.modeLabel}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  ["polling", hostingText.modePolling],
                  ["webhook", hostingText.modeWebhook],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setHostingMode(value)}
                  className={`rounded-full border px-3 py-1 font-semibold ${
                    hostingMode === value
                      ? "border-primary bg-primary/10 text-primary"
                      : "hover:bg-secondary"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-muted-foreground">
              {hostingMode === "webhook" ? hostingText.webhookHint : hostingText.pollingHint}
            </p>
          </div>
        )}
        {hostingState && (hostingState.status !== "stopped" || hostingState.lastError) && (
          <div className="rounded-xl border p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{hostingStatusLabel}</span>
              {hostingState.pid ? (
                <span className="text-muted-foreground">PID {hostingState.pid}</span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
              <span>
                {hostingText.healthLabel}:{" "}
                {hostingState.health.ok === null
                  ? hostingText.healthUnknown
                  : hostingState.health.ok
                    ? hostingText.healthOk
                    : hostingText.healthFailed}
              </span>
              <span>{hostingText.restarts(hostingState.restarts)}</span>
              <span>· {hostingState.mode}</span>
            </div>
            {hostingState.health.error && (
              <p className="mt-1 break-words text-destructive">{hostingState.health.error}</p>
            )}
            {hostingState.lastError && (
              <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words text-destructive">
                {hostingState.lastError}
              </pre>
            )}
            <p className="mt-2 font-semibold">{hostingText.alertsTitle}</p>
            {hostingState.alerts.length === 0 ? (
              <p className="mt-1 text-muted-foreground">{hostingText.noAlerts}</p>
            ) : (
              <ul className="mt-1 max-h-28 space-y-1 overflow-auto text-muted-foreground">
                {hostingState.alerts.slice(-5).map((alert) => (
                  <li key={alert.id} className="break-words">
                    <span className="font-medium text-foreground">
                      {hostingText.alertKinds[alert.kind] ?? alert.kind}
                    </span>{" "}
                    · {alert.message}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 font-semibold">{t.editor.hosting.logTitle}</p>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-muted-foreground">
              {hostingState.logTail || t.editor.hosting.noLog}
            </pre>
          </div>
        )}
        <DialogFooter className="gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
          >
            {t.editor.cancel}
          </button>
          {hostingActive && (
            <button
              type="button"
              onClick={onStopHostedBot}
              disabled={hostingBusy}
              className="flex items-center gap-2 rounded-full border border-destructive/50 px-4 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
            >
              <Square className="h-4 w-4" />
              {t.editor.hosting.stop}
            </button>
          )}
          <button
            type="button"
            onClick={onHostBot}
            disabled={
              !canHost ||
              hostingBusy ||
              !hostingState ||
              (!hostingState.tokenConfigured && !hostingToken.trim())
            }
            className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {hostingBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Rocket className="h-4 w-4" />
            )}
            {hostingBusy
              ? t.editor.hosting.starting
              : hostingActive
                ? t.editor.hosting.restart
                : t.editor.hosting.start}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
