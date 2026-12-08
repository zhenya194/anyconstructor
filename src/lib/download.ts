/**
 * Browser file downloads from in-memory data (exported flows, generated code zips).
 *
 * The object URL must outlive the click handler: revoking it synchronously can
 * cancel the download in some browsers (Firefox asks the URL again when the
 * save dialog is confirmed). The revocation is therefore deferred by a tick.
 */

/** How long the object URL stays alive after the synthetic click. */
export const DOWNLOAD_REVOKE_DELAY_MS = 1_000;

/** Triggers a browser download of `blob` under `filename`. */
export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_REVOKE_DELAY_MS);
}
