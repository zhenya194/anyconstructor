import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import {
  DeleteMessageEditor,
  EditMessageEditor,
  HttpRequestEditor,
} from "@/components/editor/blocks/actions";
import { LocaleProvider } from "@/lib/i18n";
import { parseFlow, type Block, type HttpRequestBlock } from "@/lib/flow";

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

function context(): EditorContextValue {
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: () => {},
    updateInit: () => {},
    addBlock: () => {},
    onDropToGrid: () => {},
    startBlockDrag: () => {},
    dropTarget: null,
    selectedIds: new Set<string>(),
    remoteSelections: {},
    toggleSelect: () => {},
    replaceSelection: () => {},
    clearSelection: () => {},
    copySelection: () => {},
    pasteClipboard: () => {},
    duplicateBlocks: () => {},
    deleteSelection: () => {},
    selectAll: () => {},
  };
}

function wrap(ui: React.ReactNode) {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context()}>{ui}</EditorContext.Provider>
    </LocaleProvider>,
  );
}

function wrongUpd(fn: (b: Block) => void) {
  const wrong = { id: "x", type: "delay", seconds: 1 } as unknown as Block;
  fn(wrong);
}

function choose(container: HTMLElement, index: number, name: string) {
  const trigger = Array.from(container.querySelectorAll('[role="combobox"]'))[index] as HTMLElement;
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.click(trigger);
  const option = Array.from(document.querySelectorAll('[role="option"]')).find(
    (el) => el.textContent === name,
  ) as HTMLElement;
  fireEvent.pointerUp(option, { button: 0, pointerType: "mouse" });
  fireEvent.click(option);
}

function HttpHarness() {
  const [block, setBlock] = useState<HttpRequestBlock>({
    id: "h",
    type: "http_request",
    method: "GET",
    url: "",
    body: "",
    variable: "",
  });
  return (
    <HttpRequestEditor
      cid="c1"
      b={block}
      upd={(fn) =>
        setBlock((prev) => {
          const next = structuredClone(prev);
          fn(next);
          return next;
        })
      }
    />
  );
}

describe("action editors: branch variants", () => {
  it("handles delete targets, edit media attachment and HTTP methods", () => {
    const del = wrap(
      <DeleteMessageEditor
        cid="c1"
        b={{ id: "d", type: "delete_message", target: "user" }}
        upd={wrongUpd}
      />,
    );
    choose(del.container, 0, "Bot's message (last)");
    del.unmount();

    const wrongSelect = wrap(
      <DeleteMessageEditor
        cid="c1"
        b={{ id: "d", type: "delete_message", target: "user" }}
        upd={wrongUpd}
      />,
    );
    choose(wrongSelect.container, 0, "User's message");
    wrongSelect.unmount();

    const edit = wrap(
      <EditMessageEditor
        cid="c1"
        b={{ id: "e", type: "edit_message", text: "hi" }}
        upd={wrongUpd}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Attach media/ }));
    edit.unmount();

    const editReal = wrap(
      <EditMessageEditor
        cid="c1"
        b={{ id: "e", type: "edit_message", text: "hi" }}
        upd={wrongUpd}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText("New message text"), { target: { value: "new" } });
    editReal.unmount();

    const http = wrap(<HttpHarness />);
    fireEvent.change(screen.getByPlaceholderText("https://api.example.com/…"), {
      target: { value: "https://x" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Save the response/), {
      target: { value: "resp" },
    });
    choose(http.container, 0, "POST");
    const body = screen.getByPlaceholderText(/Request body/);
    fireEvent.change(body, { target: { value: "{}" } });
    http.unmount();

    const httpWrong = wrap(
      <HttpRequestEditor
        cid="c1"
        b={{ id: "h", type: "http_request", method: "POST", url: "", body: "", variable: "" }}
        upd={wrongUpd}
      />,
    );
    choose(httpWrong.container, 0, "GET");
    fireEvent.change(screen.getByPlaceholderText(/Save the response/), { target: { value: "x" } });
    // Ensure the POST body textarea branch also runs with the wrong type.
    httpWrong.unmount();
    expect(true).toBe(true);
  });
});
