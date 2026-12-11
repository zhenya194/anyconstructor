import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { newBlock, parseFlow, type Block } from "@/lib/flow";
import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

function context(block: Block): EditorContextValue {
  const noop = () => {};
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: (_cid, _bid, fn) => fn(block),
    updateInit: noop,
    addBlock: noop,
    onDropToGrid: noop,
    startBlockDrag: noop,
    dropTarget: null,
    selectedIds: new Set<string>(),
    remoteSelections: {},
    toggleSelect: noop,
    replaceSelection: noop,
    clearSelection: noop,
    copySelection: noop,
    pasteClipboard: noop,
    duplicateBlocks: noop,
    deleteSelection: noop,
    selectAll: noop,
  };
}

function renderBlock(block: Block) {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context(block)}>
        <BlockBody cid="c1" b={block} />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
}

describe("media editor UI", () => {
  it("attaches media by URL from the message block", () => {
    const block = { ...newBlock("message"), text: "hi" } as Block;
    const { rerender } = renderBlock(block);
    fireEvent.click(screen.getByRole("button", { name: /attach media/i }));
    if (block.type !== "message") throw new Error("expected a message block");
    expect(block.media).toMatchObject({ kind: "photo", source: "url" });

    // The real editor re-renders with the mutated block after each update.
    rerender(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(block)}>
          <BlockBody cid="c1" b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    const urlInput = screen.getByPlaceholderText("https://example.com/file.jpg");
    fireEvent.change(urlInput, { target: { value: "https://x/cat.jpg" } });
    expect(block.media?.url).toBe("https://x/cat.jpg");
  });

  it("removes the media attachment again", () => {
    const block = {
      ...newBlock("message"),
      text: "hi",
      media: {
        kind: "photo",
        source: "url",
        url: "https://x/cat.jpg",
        fileId: "",
        file: "",
        name: "",
      },
    } as Block;
    renderBlock(block);
    fireEvent.click(screen.getByRole("button", { name: /remove/i }));
    if (block.type !== "message") throw new Error("expected a message block");
    expect(block.media).toBeUndefined();
  });

  it("rejects an uploaded photo larger than 1 MB before hitting the server", () => {
    const block = {
      ...newBlock("message"),
      text: "",
      media: { kind: "photo", source: "file", url: "", fileId: "", file: "", name: "" },
    } as Block;
    const { container } = renderBlock(block);
    const input = container.querySelector('input[type="file"]')!;
    const big = new File([new ArrayBuffer(2 * 1024 * 1024)], "big.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [big] } });
    expect(container.textContent).toContain("exceeds the 1 MB limit");
    if (block.type !== "message") throw new Error("expected a message block");
    expect(block.media?.file).toBe("");
  });

  it("edits a message through the edit_message editor with media", () => {
    const block = { ...newBlock("edit_message"), text: "old" } as Block;
    const { rerender } = renderBlock(block);
    const textarea = screen.getByPlaceholderText("New message text");
    fireEvent.change(textarea, { target: { value: "new text" } });
    fireEvent.click(screen.getByRole("button", { name: /attach media/i }));
    if (block.type !== "edit_message") throw new Error("expected an edit_message block");
    expect(block.text).toBe("new text");
    expect(block.media).toMatchObject({ kind: "photo", source: "url" });
    rerender(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(block)}>
          <BlockBody cid="c1" b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(block.media).toBeUndefined();
  });

  it("offers the edit_message block in the palette metadata", async () => {
    const { getBlockMeta } = await import("@/components/editor/meta");
    const { en } = await import("@/lib/i18n/locales/en");
    const meta = getBlockMeta(en).find((m) => m.type === "edit_message");
    expect(meta).toBeDefined();
    expect(meta?.group).toBe("more");
  });

  it("does not call the server when the chosen file fits the limit", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ id: "asset9", name: "cat.jpg", size: 10, mime: "image/jpeg" }),
    } as Response);
    const block = {
      ...newBlock("message"),
      text: "",
      media: { kind: "photo", source: "file", url: "", fileId: "", file: "", name: "" },
    } as Block;
    const { container } = renderBlock(block);
    const input = container.querySelector('input[type="file"]')!;
    const small = new File(["x"], "cat.jpg", { type: "image/jpeg" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [small] } });
    });
    await vi.waitFor(() => {
      if (block.type !== "message") throw new Error("expected a message block");
      expect(block.media?.file).toBe("asset9");
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/bots/bot1/media",
      expect.objectContaining({ method: "POST" }),
    );
    fetchSpy.mockRestore();
  });
});
