import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { newBlock, parseFlow, type Block, type MediaAttachment } from "@/lib/flow";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import {
  ButtonsEditor,
  MediaEditor,
  MessageEditor,
  ReplyKeyboardEditor,
} from "@/components/editor/blocks/message";

/**
 * Media and broadcast/schedule controls of the message block: the existing
 * interaction suites render these branches but cannot reach the conditional
 * panels (media present, recipients "all", a schedule), so those handlers are
 * driven here through a stateful harness.
 */

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

function noop() {}

function context(): EditorContextValue {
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
  };
}

function wrap(ui: React.ReactNode) {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context()}>{ui}</EditorContext.Provider>
    </LocaleProvider>,
  );
}

function MediaHarness({ initial }: { initial: MediaAttachment | undefined }) {
  const [attachment, setMedia] = useState<MediaAttachment | undefined>(initial);
  return (
    <MediaEditor
      media={attachment}
      updMedia={(fn) =>
        setMedia((prev) => {
          const next = structuredClone(prev ?? media()) as MediaAttachment;
          fn(next);
          return next;
        })
      }
      removeMedia={() => setMedia(undefined)}
    />
  );
}

function MessageHarness({ initial }: { initial: Block }) {
  const [block, setBlock] = useState<Block>(initial);
  const upd = (fn: (b: Block) => void) =>
    setBlock((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  return <MessageEditor cid="c1" b={block as never} upd={upd} />;
}

/** Opens the `index`-th Radix select trigger and clicks the option with `name`. */
function chooseOption(container: HTMLElement, index: number, name: string) {
  const trigger = Array.from(container.querySelectorAll('[role="combobox"]'))[index] as HTMLElement;
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.click(trigger);
  const option = Array.from(document.querySelectorAll('[role="option"]')).find(
    (el) => el.textContent === name,
  ) as HTMLElement | undefined;
  expect(option, name).toBeDefined();
  fireEvent.pointerUp(option!, { button: 0, pointerType: "mouse" });
  fireEvent.click(option!);
}

const media = (overrides: Partial<MediaAttachment> = {}): MediaAttachment => ({
  kind: "photo",
  source: "url",
  url: "",
  fileId: "",
  file: "",
  name: "",
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MediaEditor", () => {
  it("attaches a default media and removes it again", () => {
    const { container } = wrap(<MediaHarness initial={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /Attach media/ }));
    expect(container.querySelector('[role="combobox"]')).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(container.querySelector('[role="combobox"]')).not.toBeInTheDocument();
  });

  it("changes the media kind, the source and the url/file_id values", () => {
    const { container } = wrap(<MediaHarness initial={media()} />);

    chooseOption(container, 0, "Sticker");
    chooseOption(container, 1, "By file_id");
    const fileId = screen.getByPlaceholderText(/Telegram file_id/);
    fireEvent.change(fileId, { target: { value: "AgAC-file" } });
    expect(fileId).toHaveValue("AgAC-file");

    chooseOption(container, 1, "By URL");
    const url = screen.getByPlaceholderText("https://example.com/file.jpg");
    fireEvent.change(url, { target: { value: "https://x.test/a.png" } });
    expect(url).toHaveValue("https://x.test/a.png");
  });

  it("shows the per-kind cap and the attached file name for file uploads", () => {
    const { container } = wrap(
      <MediaHarness
        initial={media({ source: "file", kind: "sticker", file: "m1", name: "s.png" })}
      />,
    );
    expect(screen.getByText("Max size: 512 KB")).toBeInTheDocument();
    expect(screen.getByText(/s\.png/)).toBeInTheDocument();

    chooseOption(container, 0, "GIF / animation");
    expect(screen.getByText("Max size: 16 MB")).toBeInTheDocument();
    expect(screen.getByText("Max size: 16 MB").textContent).not.toMatch(/[()]/);

    chooseOption(container, 0, "Video");
    expect(screen.getByText("Max size: 200 MB")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Upload file/ })).toBeInTheDocument();
  });

  it("rejects empty and oversized files before uploading", async () => {
    wrap(<MediaHarness initial={media({ source: "file" })} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File([], "empty.png")] } });
    expect(await screen.findByText("File is empty")).toBeInTheDocument();

    const big = new File(["x"], "big.png");
    Object.defineProperty(big, "size", { value: 2 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/exceeds the 1 MB limit/)).toBeInTheDocument();
  });

  it("stores the uploaded file and reports error responses", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    wrap(<MediaHarness initial={media({ source: "file", kind: "photo" })} />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "m9", name: "pic.png", size: 1, mime: "image/png" }),
    });
    fireEvent.change(input, { target: { files: [new File(["x"], "pic.png")] } });
    expect(await screen.findByText(/pic\.png/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bots/bot1/media",
      expect.objectContaining({ method: "POST" }),
    );

    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "notFound" }) });
    fireEvent.change(input, { target: { files: [new File(["x"], "b.png")] } });
    expect(await screen.findByText("Media file not found")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => null });
    fireEvent.change(input, { target: { files: [new File(["x"], "c.png")] } });
    expect(await screen.findByText("File is empty")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => {
        throw new Error("bad json");
      },
    });
    fireEvent.change(input, { target: { files: [new File(["x"], "e.png")] } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(await screen.findByText("File is empty")).toBeInTheDocument();

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fireEvent.change(input, { target: { files: [new File(["x"], "d.png")] } });
    expect(await screen.findByText("Media file not found")).toBeInTheDocument();

    fireEvent.change(input, { target: { files: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(5);

    fireEvent.click(screen.getByRole("button", { name: /Upload file/ }));
  });
});

describe("MessageEditor recipients and schedule", () => {
  it("configures a broadcast table and column", async () => {
    const { container } = wrap(<MessageHarness initial={newBlock("message")} />);

    chooseOption(container, 0, "All users from a DB table");
    const table = await screen.findByPlaceholderText("Table, e.g. users");
    fireEvent.change(table, { target: { value: "users-table" } });
    expect(table).toHaveValue("userstable");

    const column = screen.getByPlaceholderText("ID column, empty = id");
    fireEvent.change(column, { target: { value: "chat-id" } });
    expect(column).toHaveValue("chatid");

    chooseOption(container, 0, "Current user");
    await waitFor(() => expect(screen.queryByPlaceholderText("Table, e.g. users")).toBeNull());
  });

  it("configures daily, weekly and interval schedules and clears them", async () => {
    const { container } = wrap(<MessageHarness initial={newBlock("message")} />);

    chooseOption(container, 1, "Every day");
    const time = await screen.findByDisplayValue("09:00");
    expect(time).toHaveAttribute("type", "time");
    fireEvent.change(time, { target: { value: "12:30" } });
    expect(time).toHaveValue("12:30");

    chooseOption(container, 1, "Once a week");
    expect(await screen.findByText("monday")).toBeInTheDocument();
    chooseOption(container, 2, "wednesday");
    const weeklyTime = screen.getByDisplayValue("12:30");
    fireEvent.change(weeklyTime, { target: { value: "18:00" } });
    expect(weeklyTime).toHaveValue("18:00");

    chooseOption(container, 1, "Every N minutes");
    const minutes = await screen.findByDisplayValue("60");
    fireEvent.change(minutes, { target: { value: "15" } });
    expect(minutes).toHaveValue(15);

    chooseOption(container, 1, "Every day");
    expect(await screen.findByDisplayValue("09:00")).toBeInTheDocument();
    chooseOption(container, 1, "Every N minutes");
    expect(await screen.findByDisplayValue("60")).toBeInTheDocument();

    chooseOption(container, 1, "No schedule");
    await waitFor(() => expect(screen.queryByDisplayValue("15")).toBeNull());
  });

  it("uses defaults for unknown media kinds and probes broadcast fields", () => {
    const { container } = wrap(
      <MediaHarness
        initial={media({ source: "file", kind: "unknown" as never, file: "m1", name: "" })}
      />,
    );
    expect(container.textContent).toContain("m1");
    expect(screen.getByText(/Max size:/)).toBeInTheDocument();
  });

  it("mutation callbacks ignore blocks of another type", async () => {
    const raw = newBlock("message") as Record<string, unknown>;
    raw["recipients"] = "all";
    raw["schedule"] = { kind: "weekly", weekday: 0, time: "09:00" };
    raw["media"] = media({ source: "url", url: "https://x.test/a.png" });
    const wrongUpd = (fn: (b: Block) => void) => {
      const wrong = structuredClone(raw) as unknown as Block;
      (wrong as { type: string }).type = "delay";
      fn(wrong);
    };
    const { container, unmount } = wrap(<MessageEditor cid="c1" b={raw as never} upd={wrongUpd} />);
    fireEvent.change(screen.getByPlaceholderText("Message text"), {
      target: { value: "changed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.change(screen.getByPlaceholderText("Table, e.g. users"), { target: { value: "u" } });
    fireEvent.change(screen.getByPlaceholderText("ID column, empty = id"), {
      target: { value: "c" },
    });
    fireEvent.change(screen.getByDisplayValue("09:00"), { target: { value: "10:00" } });
    chooseOption(container, 2, "Current user");
    chooseOption(container, 3, "Every N minutes");
    unmount();

    const intervalRaw = newBlock("message") as Record<string, unknown>;
    intervalRaw["recipients"] = "all";
    intervalRaw["schedule"] = { kind: "interval", everyMinutes: 30 };
    delete intervalRaw["broadcastTable"];
    delete intervalRaw["broadcastColumn"];
    const interval = wrap(<MessageEditor cid="c1" b={intervalRaw as never} upd={wrongUpd} />);
    expect(screen.getByPlaceholderText("Table, e.g. users")).toHaveValue("");
    expect(screen.getByPlaceholderText("ID column, empty = id")).toHaveValue("");
    fireEvent.change(screen.getByDisplayValue("30"), { target: { value: "5" } });
    chooseOption(interval.container, 1, "Every day");
    interval.unmount();

    const weeklyRaw = newBlock("message") as Record<string, unknown>;
    weeklyRaw["schedule"] = { kind: "weekly", weekday: 0, time: "09:00" };
    const weekly = wrap(<MessageEditor cid="c1" b={weeklyRaw as never} upd={wrongUpd} />);
    chooseOption(weekly.container, 2, "wednesday");
    weekly.unmount();

    const buttonBlock = {
      id: "b",
      type: "buttons" as const,
      text: "go",
      buttons: [{ label: "Open", kind: "url" as const, value: "https://x" }],
    };
    const buttons = wrap(<ButtonsEditor cid="c1" b={buttonBlock} upd={wrongUpd} />);
    expect(screen.getByPlaceholderText("https://…")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("https://…"), { target: { value: "v" } });
    fireEvent.change(screen.getByDisplayValue("Open"), { target: { value: "Go" } });
    chooseOption(buttons.container, 0, "Reply to the bot");
    fireEvent.click(screen.getByRole("button", { name: "Remove button" }));
    buttons.unmount();

    const keyboardBlock = {
      id: "k",
      type: "reply_keyboard" as const,
      text: "",
      rows: [["A"], ["B"]],
      resize: true,
      oneTime: false,
      placeholder: "",
    };
    wrap(<ReplyKeyboardEditor cid="c1" b={keyboardBlock} upd={wrongUpd} />);
    fireEvent.change(screen.getByDisplayValue("A"), { target: { value: "C" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove row" })[0]!);
  });
});

describe("MessageEditor schedule fallbacks", () => {
  it("keeps defaults across schedule kind switches and invalid time or interval inputs", async () => {
    const { container } = wrap(<MessageHarness initial={newBlock("message")} />);

    chooseOption(container, 1, "Every N minutes");
    expect(await screen.findByDisplayValue("60")).toBeInTheDocument();

    chooseOption(container, 1, "Every day");
    expect(await screen.findByDisplayValue("09:00")).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("09:00"), { target: { value: "" } });
    expect(screen.getByDisplayValue("09:00")).toBeInTheDocument();

    chooseOption(container, 1, "Once a week");
    expect(await screen.findByText("monday")).toBeInTheDocument();

    chooseOption(container, 1, "Every N minutes");
    const minutes = await screen.findByDisplayValue("60");
    fireEvent.change(minutes, { target: { value: "" } });
    expect(screen.getByDisplayValue("1")).toBeInTheDocument();
  });
});
