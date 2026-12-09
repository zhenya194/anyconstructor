import { afterEach, describe, expect, it, vi } from "vitest";

import { DOWNLOAD_REVOKE_DELAY_MS, downloadBlob } from "@/lib/download";

describe("downloadBlob", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clicks a download link and revokes the object URL only after the download had time to start", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const click = vi.fn();
    const anchor = { href: "", download: "", rel: "", click } as unknown as HTMLAnchorElement;
    vi.spyOn(document, "createElement").mockReturnValue(anchor);

    downloadBlob(new Blob(["x"], { type: "application/json" }), "bot.anyconstructor.json");

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(anchor.href).toBe("blob:test");
    expect(anchor.download).toBe("bot.anyconstructor.json");
    expect(click).toHaveBeenCalledOnce();
    // Revoking synchronously would cancel the download in some browsers.
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DOWNLOAD_REVOKE_DELAY_MS);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });

  it("does nothing when there is no document (server render)", () => {
    const createObjectURL = vi.fn(() => "blob:test");
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
    const original = document;
    vi.stubGlobal("document", undefined);

    downloadBlob(new Blob(["x"]), "file.json");

    expect(createObjectURL).not.toHaveBeenCalled();
    vi.stubGlobal("document", original);
  });
});
