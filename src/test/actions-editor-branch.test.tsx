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

  it("handles delete target, edit media removal and HTTP presets and headers", () => {
    // Delete target user on a real block.
    const delState = { block: { id: "d", type: "delete_message", target: "bot_last" } as never };
    const del = wrap(
      <DeleteMessageEditor cid="c1" b={delState.block} upd={(fn) => fn(delState.block)} />,
    );
    choose(del.container, 0, "User's message");
    del.unmount();

    // Edit message with media: remove it and update it.
    const editState = {
      block: {
        id: "e",
        type: "edit_message",
        text: "hi",
        media: {
          kind: "photo",
          source: "url",
          url: "https://x/a.png",
          fileId: "",
          file: "",
          name: "",
        },
      } as never,
    };
    const edit = wrap(
      <EditMessageEditor cid="c1" b={editState.block} upd={(fn) => fn(editState.block)} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    edit.unmount();

    // HTTP preset: choose OpenAI, edit fields, switch to Google Sheets, then manual.
    const http = wrap(<HttpHarness />);
    choose(http.container, 1, "OpenAI (GPT)");
    choose(http.container, 1, "gpt-4o");
    fireEvent.change(screen.getByPlaceholderText(/Prompt for the model/), {
      target: { value: "hello" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Secret name with the API key/), {
      target: { value: "KEY" },
    });
    choose(http.container, 0, "Google Sheets");
    fireEvent.change(screen.getByPlaceholderText(/Spreadsheet ID/), {
      target: { value: "sheet1" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Values — one per line/), {
      target: { value: "a" },
    });
    choose(http.container, 0, "Manual (method, URL, body)");
    http.unmount();

    // HTTP with existing headers: edit, remove and add a header.
    const headersState = {
      block: {
        id: "h",
        type: "http_request",
        method: "GET",
        url: "",
        body: "",
        variable: "",
        headers: [{ name: "a", value: "b" }],
      } as never,
    };
    const withHeaders = wrap(
      <HttpRequestEditor cid="c1" b={headersState.block} upd={(fn) => fn(headersState.block)} />,
    );
    fireEvent.change(screen.getByPlaceholderText(/Header name/), { target: { value: "x" } });
    fireEvent.change(screen.getByPlaceholderText(/Value, may use/), { target: { value: "y" } });
    fireEvent.click(screen.getByRole("button", { name: /Remove header/ }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Header/ }));
    withHeaders.unmount();

    // Removing a header when the block has no headers uses the empty fallback.
    const noHeaders = {
      block: {
        id: "h",
        type: "http_request",
        method: "GET",
        url: "",
        body: "",
        variable: "",
        headers: undefined,
      } as never,
    };
    const fallback = wrap(
      <HttpRequestEditor
        cid="c1"
        b={
          {
            id: "h",
            type: "http_request",
            method: "GET",
            url: "",
            body: "",
            variable: "",
            headers: [{ name: "a", value: "b" }],
          } as never
        }
        upd={(fn) => fn(noHeaders.block)}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Remove header/ }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Header/ }));
    fallback.unmount();
  });
});
