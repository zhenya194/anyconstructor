import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import {
  newBlock,
  newInitBlock,
  parseFlow,
  type Block,
  type BlockType,
  type InitBlock,
  type InitBlockType,
} from "@/lib/flow";
import { LocaleProvider } from "@/lib/i18n";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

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
  "edit_message",
  "http_request",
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

const INIT_TYPES: InitBlockType[] = ["admin", "commands_menu", "db_init"];

function noop() {}

function context(
  flow: ReturnType<typeof parseFlow>,
  updateBlock = vi.fn(),
  updateInit = vi.fn(),
): EditorContextValue {
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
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

function exercise(container: HTMLElement) {
  for (const element of Array.from(container.querySelectorAll("input, textarea, select"))) {
    const input = element as HTMLInputElement;
    if (input.tagName === "SELECT") {
      const options = Array.from((input as unknown as HTMLSelectElement).options);
      if (options.length > 1) fireEvent.change(input, { target: { value: options[1]!.value } });
      continue;
    }
    if (input.type === "checkbox" || input.type === "radio") {
      fireEvent.click(input);
      continue;
    }
    fireEvent.change(input, { target: { value: input.type === "number" ? "7" : "abc" } });
  }
  for (const trigger of Array.from(container.querySelectorAll('[role="combobox"]'))) {
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    for (const option of Array.from(document.querySelectorAll('[role="option"]'))) {
      fireEvent.click(option);
    }
    fireEvent.keyDown(trigger, { key: "Escape" });
  }
  for (const button of Array.from(container.querySelectorAll("button"))) {
    fireEvent.click(button);
  }
}

describe("block editors tolerate updater callbacks for a different block type", () => {
  it.each(BLOCK_TYPES)("covers %s callback guards", (type) => {
    const block = newBlock(type);
    const wrongType = type === "message" ? "delay" : "message";
    const flow = parseFlow({
      commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [block] }],
    });
    const updateBlock = vi.fn((_cid: string | null, _bid: string, fn: (b: Block) => void) => {
      fn(structuredClone(block) as Block);
      fn({ ...structuredClone(block), type: wrongType } as unknown as Block);
    });
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(flow, updateBlock)}>
          <BlockBody cid="c1" b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    exercise(container);
    expect(container.innerHTML).not.toBe("");
  });

  it.each(INIT_TYPES)("covers %s init callback guards", (type) => {
    const block = newInitBlock(type);
    const wrongType: InitBlockType = type === "admin" ? "db_init" : "admin";
    const flow = parseFlow({ init: [block] });
    const updateInit = vi.fn((_bid: string, fn: (b: InitBlock) => void) => {
      fn(structuredClone(block) as InitBlock);
      fn({ ...structuredClone(block), type: wrongType } as unknown as InitBlock);
    });
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(flow, vi.fn(), updateInit)}>
          <BlockBody cid={null} b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    exercise(container);
    expect(updateInit).toHaveBeenCalled();
  });
});
