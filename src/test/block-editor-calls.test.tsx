import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { newBlock, newInitBlock, parseFlow, type Block, type InitBlock } from "@/lib/flow";
import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { EditorPalette } from "@/components/editor/EditorPalette";

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

function context(overrides: Partial<EditorContextValue> = {}): EditorContextValue {
  const noop = () => {};
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: noop,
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
    ...overrides,
  } as EditorContextValue;
}

/** Applies the editor updater immediately, like the real editor's `update` does. */
function renderInit(b: InitBlock) {
  const updateInit = vi.fn((_id: string, fn: (block: InitBlock) => void) => fn(b));
  const utils = render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context({ updateInit })}>
        <BlockBody cid={null} b={b} />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
  return { ...utils, updateInit, block: b };
}

function renderBlock(b: Block) {
  const updateBlock = vi.fn((_cid: string | null, _bid: string, fn: (block: Block) => void) =>
    fn(b),
  );
  const utils = render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context({ updateBlock })}>
        <BlockBody cid="c1" b={b} />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
  return { ...utils, updateBlock, block: b };
}

describe("commands menu editor", () => {
  it("toggles the all-commands chip and individual commands", () => {
    const menu = { ...newInitBlock("commands_menu"), all: false, commands: [] as string[] };
    const { updateInit } = renderInit(menu);

    fireEvent.click(screen.getByRole("button", { name: en.blocks.commandsMenu.allCommands }));
    expect(menu.all).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(menu.commands).toEqual(["c1"]);
    expect(updateInit).toHaveBeenCalledTimes(2);

    menu.commands = ["c1"];
    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(menu.commands).toEqual([]);
  });
});

describe("db init editor", () => {
  it("edits names, adds rows and removes tables and columns", () => {
    const db = {
      ...newInitBlock("db_init"),
      tables: [{ name: "users", columns: [{ name: "id", type: "integer" as const }] }],
    };
    const { updateInit } = renderInit(db);

    fireEvent.change(screen.getByDisplayValue("users"), { target: { value: "UsersTable" } });
    expect(db.tables[0]!.name).toBe("UsersTable");

    fireEvent.change(screen.getByDisplayValue("id"), { target: { value: "user id" } });
    expect(db.tables[0]!.columns[0]!.name).toBe("userid");

    fireEvent.click(screen.getByRole("button", { name: en.blocks.dbInit.addColumn }));
    expect(db.tables[0]!.columns).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: en.blocks.dbInit.addTable }));
    expect(db.tables).toHaveLength(2);

    fireEvent.click(screen.getAllByRole("button", { name: en.blocks.dbInit.removeColumn })[0]!);
    expect(db.tables[0]!.columns).toHaveLength(1);

    fireEvent.click(screen.getAllByRole("button", { name: en.blocks.dbInit.removeTable })[0]!);
    expect(db.tables).toHaveLength(1);
    expect(updateInit).toHaveBeenCalled();
  });

  it("changes a column type", () => {
    const db = {
      ...newInitBlock("db_init"),
      tables: [{ name: "users", columns: [{ name: "id", type: "integer" as const }] }],
    };
    const { container } = renderInit(db);

    chooseOption(container, en.blocks.dbInit.typeText);
    expect(db.tables[0]!.columns[0]!.type).toBe("text");
  });
});

describe("admin editor", () => {
  it("edits ids, toggles permissions and adds/removes admins", () => {
    const admin = {
      ...newInitBlock("admin"),
      admins: [{ userId: "42", permissions: ["stats" as const] }],
    };
    const { updateInit } = renderInit(admin);

    fireEvent.change(screen.getByDisplayValue("42"), { target: { value: "007x" } });
    expect(admin.admins[0]!.userId).toBe("007");

    fireEvent.click(screen.getByRole("button", { name: en.editor.adminPermissions.stats }));
    expect(admin.admins[0]!.permissions).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: en.blocks.admin.addAdmin }));
    expect(admin.admins).toHaveLength(2);

    fireEvent.click(screen.getAllByRole("button", { name: en.blocks.admin.removeAdmin })[0]!);
    expect(admin.admins).toHaveLength(1);
    expect(updateInit).toHaveBeenCalled();
  });

  it("changes the permission of an admin-if block", () => {
    const block = { ...newBlock("admin_if") } as Block;
    renderBlock(block);
    const select = document.querySelector("select")!;
    fireEvent.change(select, { target: { value: "broadcast" } });
    expect((block as { permission: string }).permission).toBe("broadcast");
  });
});

describe("action editors", () => {
  it("updates reaction, delay, goto, http and variable fields", () => {
    const reaction = renderBlock(newBlock("reaction") as Block);
    fireEvent.click(screen.getAllByRole("button")[0]!);
    fireEvent.click(screen.getByRole("checkbox"));
    reaction.unmount();

    const delay = renderBlock(newBlock("delay") as Block);
    fireEvent.change(delay.container.querySelector('input[type="number"]')!, {
      target: { value: "999" },
    });
    expect((delay.block as { seconds: number }).seconds).toBe(60);
    delay.unmount();

    const goto = renderBlock(newBlock("goto") as Block);
    fireEvent.change(screen.getByPlaceholderText(en.blocks.goto.commandPlaceholder), {
      target: { value: "Help!" },
    });
    goto.unmount();

    const http = renderBlock(newBlock("http_request") as Block);
    fireEvent.change(screen.getByPlaceholderText("https://api.example.com/…"), {
      target: { value: "https://x" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.blocks.httpRequest.variablePlaceholder), {
      target: { value: "Result" },
    });
    http.unmount();

    const variable = renderBlock(newBlock("set_variable") as Block);
    fireEvent.change(screen.getByPlaceholderText(en.blocks.setVariable.valuePlaceholder), {
      target: { value: "42" },
    });
    expect((variable.block as { value: string }).value).toBe("42");
    variable.unmount();
  });

  it("changes a Discord role action and the inline button kind", () => {
    const role = { ...newBlock("set_role") } as Block;
    const roleRender = renderBlock(role);
    chooseOption(roleRender.container, en.blocks.discord.remove);
    expect((role as { action: string }).action).toBe("remove");
    roleRender.unmount();

    const buttons = { ...newBlock("buttons") } as Block;
    const buttonsRender = renderBlock(buttons);
    chooseOption(buttonsRender.container, en.blocks.message.linkButtonKind);
    expect((buttons as { buttons: { kind: string }[] }).buttons[0]!.kind).toBe("url");
  });

  it("changes the delete target and the http method and body", () => {
    const del = renderBlock(newBlock("delete_message") as Block);
    chooseOption(del.container, en.blocks.deleteMessage.user);
    expect((del.block as { target: string }).target).toBe("user");
    del.unmount();

    const http = renderBlock(newBlock("http_request") as Block);
    chooseOption(http.container, "POST");
    expect((http.block as { method: string }).method).toBe("POST");
    http.unmount();
    const rerendered = renderBlock(http.block);
    const body = rerendered.container.querySelector("textarea")!;
    fireEvent.change(body, { target: { value: '{"a":1}' } });
    expect((http.block as { body: string }).body).toBe('{"a":1}');
    rerendered.unmount();
  });
});

/** Opens a Radix select trigger inside `container` and picks the option `name`. */
function chooseOption(container: HTMLElement, name: string) {
  const trigger = container.querySelector('[role="combobox"]') as HTMLElement;
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.click(trigger);
  const option = Array.from(document.querySelectorAll('[role="option"]')).find(
    (el) => el.textContent === name,
  ) as HTMLElement | undefined;
  if (option) {
    fireEvent.pointerUp(option, { button: 0, pointerType: "mouse" });
    fireEvent.click(option);
  } else {
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });
  }
}

describe("poll editor", () => {
  it("moves the quiz answer down when the answered option is removed", () => {
    const quiz = {
      ...newBlock("quiz"),
      options: ["A", "B", "C"],
      correct: 1,
    } as Block;
    const { block } = renderBlock(quiz);
    const removes = screen.getAllByRole("button", { name: en.blocks.poll.removeOption });
    fireEvent.click(removes[1]!);
    expect((block as { correct: number }).correct).toBe(1);
    expect((block as { options: string[] }).options).toHaveLength(2);
  });

  it("adds options and picks the quiz answer", () => {
    const poll = renderBlock(newBlock("poll") as Block);
    const before = (poll.block as { options: string[] }).options.length;
    fireEvent.click(screen.getByRole("button", { name: en.blocks.poll.addOption }));
    expect((poll.block as { options: string[] }).options).toHaveLength(before + 1);
    poll.unmount();

    const quiz = renderBlock(newBlock("quiz") as Block);
    fireEvent.click(screen.getAllByRole("radio")[1]!);
    expect((quiz.block as { correct: number }).correct).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: en.blocks.poll.addOption }));
    quiz.unmount();
  });
});

describe("editor palette search", () => {
  it("filters, clears with the button and with Escape", () => {
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorPalette
          platform="telegram"
          addTrigger={vi.fn()}
          addInit={vi.fn()}
          addBlock={vi.fn()}
        />
      </LocaleProvider>,
    );
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "message" } });
    expect(container.textContent).toContain(en.editor.blockMeta.message);

    fireEvent.click(screen.getByRole("button", { name: en.editor.clearSearch }));
    expect((input as HTMLInputElement).value).toBe("");

    fireEvent.change(input, { target: { value: "zzz" } });
    expect(container.textContent).toContain(en.editor.searchNoResults);
    fireEvent.keyDown(input, { key: "Escape" });
    expect((input as HTMLInputElement).value).toBe("");
  });
});
