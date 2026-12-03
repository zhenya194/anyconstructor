import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import {
  newBlock,
  newInitBlock,
  parseFlow,
  type Block,
  type BlockType,
  type InitBlock,
  type InitBlockType,
} from "@/lib/flow";
import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";

const BLOCK_TYPES: BlockType[] = [
  "message",
  "buttons",
  "poll",
  "quiz",
  "reaction",
  "ask",
  "set_variable",
  "pin_message",
  "delete_message",
  "http_request",
  "stars_invoice",
  "stars_refund",
  "goto",
  "delay",
  "fsm_set",
  "fsm_reset",
  "fsm_if",
  "fsm_listen",
  "reply_keyboard",
  "remove_keyboard",
  "select_menu",
  "admin_if",
  "db_insert",
  "db_get",
  "db_update",
  "db_delete",
  "embed",
  "set_role",
];

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

function context(updateBlock = vi.fn(), updateInit = vi.fn()): EditorContextValue {
  const noop = () => {};
  return {
    flow,
    bot: { name: "bot", platform: "telegram", role: "owner" },
    updateBlock,
    updateInit,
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

function renderBlock(b: Block | InitBlock, cid: string | null = "c1") {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context()}>
        <BlockBody cid={cid} b={b} />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
}

describe("block editors", () => {
  it("renders every command block editor", () => {
    for (const type of BLOCK_TYPES) {
      const { container, unmount } = renderBlock(newBlock(type));
      expect(container.innerHTML, type).not.toBe("");
      unmount();
    }
  });

  it("renders every init block editor without a command id", () => {
    for (const type of ["admin", "commands_menu", "db_init"] as InitBlockType[]) {
      const { container, unmount } = renderBlock(newInitBlock(type), null);
      expect(container.innerHTML, type).not.toBe("");
      unmount();
    }
  });

  it("edits text fields through the shared updater", () => {
    const updateBlock = vi.fn();
    const message = newBlock("message") as Block;
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(updateBlock)}>
          <BlockBody cid="c1" b={message} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    const input = container.querySelector("textarea, input")!;
    fireEvent.change(input, { target: { value: "Edited text" } });
    expect(updateBlock).toHaveBeenCalled();
  });

  it("adds and removes list entries", () => {
    const updateBlock = vi.fn();
    for (const type of ["poll", "buttons", "db_insert", "reply_keyboard"] as BlockType[]) {
      const { container, unmount } = render(
        <LocaleProvider initialLocale="en">
          <EditorContext.Provider value={context(updateBlock)}>
            <BlockBody cid="c1" b={newBlock(type)} />
          </EditorContext.Provider>
        </LocaleProvider>,
      );
      for (const button of container.querySelectorAll("button")) {
        fireEvent.click(button);
      }
      unmount();
    }
    expect(updateBlock).toHaveBeenCalled();
  });
});
