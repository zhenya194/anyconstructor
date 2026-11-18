/** Triggers a browser "save as" for in-memory data without a server round-trip. */
export function downloadBlob(data: Blob | Uint8Array, fileName: string, mimeType: string): void {
  const blob =
    data instanceof Blob ? data : new Blob([data.buffer as ArrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the browser a tick to start the download before revoking the URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Turns a title into a safe file name (ASCII, no spaces-only names). */
export function downloadFileName(name: string, extension: string): string {
  const base = name
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return `${base || "score"}.${extension}`;
}
