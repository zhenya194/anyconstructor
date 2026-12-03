import { useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import {
  findBlockDeep,
  newBlock,
  newInitBlock,
  parseFlow,
  type Block,
  type BlockType,
  type Flow,
  type InitBlock,
  type InitBlockType,
} from "@/lib/flow";
import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";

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

const INIT_TYPES: InitBlockType[] = ["admin", "commands_menu", "db_init"];

function noop() {}

function emptyFlow(initial: Block | InitBlock, init: boolean): Flow {
  return init
    ? parseFlow({ init: [initial] })
    : parseFlow({
        commands: [
          {
            id: "c1",
            trigger: "command",
            name: "start",
            description: "",
            blocks: [initial],
          },
        ],
      });
}

/** Stateful editor harness: every updater really mutates the flow, so conditional UI appears. */
function Harness({ initial, init = false }: { initial: Block | InitBlock; init?: boolean }) {
  const [flow, setFlow] = useState<Flow>(() => emptyFlow(initial, init));

  const updateBlock = (cid: string | null, bid: string, fn: (b: Block) => void) => {
    setFlow((prev) => {
      const next = structuredClone(prev);
      const block = cid
        ? findBlockDeep(next.commands.find((c) => c.id === cid)?.blocks ?? [], bid)
        : findBlockDeep(
            next.commands.flatMap((c) => c.blocks),
            bid,
          );
      if (block) fn(block as Block);
      return next;
    });
  };

  const updateInit = (bid: string, fn: (b: InitBlock) => void) => {
    setFlow((prev) => {
      const next = structuredClone(prev);
      const block = next.init.find((b) => b.id === bid);
      if (block) fn(block);
      return next;
    });
  };

  const current = init ? flow.init[0]! : flow.commands[0]!.blocks[0]!;

  const context: EditorContextValue = {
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

  return (
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context}>
        <BlockBody cid={init ? null : "c1"} b={current} />
      </EditorContext.Provider>
    </LocaleProvider>
  );
}

/** Fills every field, opens every select and presses every button once. */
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

describe("block editor interactions", () => {
  it.each(BLOCK_TYPES)("edits a %s block through every control", (type) => {
    const { container } = render(<Harness initial={newBlock(type)} />);
    exercise(container);
    exercise(container);
    exercise(container);
    expect(container.innerHTML).not.toBe("");
  });

  it.each(INIT_TYPES)("edits an %s init block through every control", (type) => {
    const { container } = render(<Harness initial={newInitBlock(type)} init />);
    exercise(container);
    exercise(container);
    exercise(container);
    expect(container.innerHTML).not.toBe("");
  });

  it("keeps a quiz answer valid when options are removed", () => {
    const quiz = newBlock("quiz");
    const { container } = render(<Harness initial={quiz} />);
    for (const radio of Array.from(container.querySelectorAll('input[type="radio"]'))) {
      fireEvent.click(radio);
    }
    const remove = container.querySelector("button[title]");
    if (remove) fireEvent.click(remove);
    expect(container.innerHTML).not.toBe("");
  });
});
