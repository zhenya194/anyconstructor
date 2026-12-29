import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BlockCard } from "@/components/editor/BlockCard";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { ReactionEditor, HttpRequestEditor } from "@/components/editor/blocks/actions";
import { LocaleProvider } from "@/lib/i18n";
import { parseFlow, type Block, type Flow, type HttpRequestBlock } from "@/lib/flow";

function mockContext(flow: Flow, block: Block): EditorContextValue {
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

describe("editor block typography", () => {
  it("uses readable text-sm sizing for the block card header, counter and reaction controls", () => {
    const flow = parseFlow({ commands: [] });
    const block: Block = { id: "r1", type: "reaction", emoji: "👍", big: false };
    const ctx = mockContext(flow, block);
    render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={block}
            order={3}
            onDelete={() => {}}
            width={320}
            height={380}
            label="Reaction to message"
            icon={null}
            body={<ReactionEditor b={block} upd={() => {}} cid={null} />}
          />
        </EditorContext.Provider>
      </LocaleProvider>,
    );

    expect(screen.getByText("Reaction to message")).toHaveClass("text-sm");
    expect(screen.getByText("3")).toHaveClass("text-xs");
    const bigLabel = screen.getByRole("checkbox").closest("label");
    expect(bigLabel).toHaveClass("text-sm");
  });

  it("uses readable text-sm sizing for block editor hints and inputs", () => {
    const block: HttpRequestBlock = {
      id: "h1",
      type: "http_request",
      method: "GET",
      url: "https://example.com",
      body: "",
      variable: "",
      headers: [],
    };
    render(
      <LocaleProvider initialLocale="en">
        <HttpRequestEditor b={block} upd={() => {}} cid={null} />
      </LocaleProvider>,
    );
    const input = document.querySelector("input")!;
    expect(input).toHaveClass("text-sm");
    expect(input).not.toHaveClass("text-xs");
  });
});
