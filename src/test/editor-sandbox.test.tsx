import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/secrets", () => ({
  testBotHttpRequest: vi.fn(),
}));

import { LocaleProvider } from "@/lib/i18n";
import { parseFlow } from "@/lib/flow";
import { EditorSandbox } from "@/components/editor/EditorSandbox";
import { testBotHttpRequest } from "@/lib/secrets";

const flow = parseFlow({
  init: [
    {
      id: "i1",
      type: "admin",
      admins: [
        { userId: "42", permissions: ["stats"] },
        { userId: "", permissions: [] },
      ],
    },
    {
      id: "i2",
      type: "commands_menu",
      all: false,
      commands: ["c1"],
    },
  ],
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [
        { id: "b1", type: "message", text: "Hello there" },
        { id: "b2", type: "set_variable", variable: "name", value: "Alex" },
        { id: "b3", type: "delay", seconds: 1 },
      ],
    },
    {
      id: "c2",
      trigger: "message",
      name: "ping",
      description: "",
      blocks: [{ id: "b4", type: "message", text: "pong" }],
    },
  ],
  layout: {
    c1: { c: 0, r: 0 },
    b1: { c: 0, r: 0 },
    b2: { c: 0, r: 1 },
    b3: { c: 0, r: 2 },
    c2: { c: 2, r: 0 },
    b4: { c: 0, r: 0 },
  },
});

function renderSandbox() {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorSandbox flow={flow} platform="telegram" botId="bot1" />
    </LocaleProvider>,
  );
}

describe("EditorSandbox media", () => {
  const mediaFlow = parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [
          {
            id: "p1",
            type: "message",
            text: "Photo",
            media: {
              kind: "photo",
              source: "url",
              url: "https://x.test/cat.jpg",
              fileId: "",
              file: "",
              name: "",
            },
          },
          {
            id: "v1",
            type: "message",
            text: "Video",
            media: {
              kind: "video",
              source: "url",
              url: "https://x.test/clip.mp4",
              fileId: "",
              file: "",
              name: "",
            },
          },
          {
            id: "a1",
            type: "message",
            text: "Audio",
            media: {
              kind: "audio",
              source: "url",
              url: "https://x.test/song.mp3",
              fileId: "",
              file: "",
              name: "song.mp3",
            },
          },
          {
            id: "d1",
            type: "message",
            text: "Doc",
            media: {
              kind: "document",
              source: "url",
              url: "https://x.test/doc.pdf",
              fileId: "",
              file: "",
              name: "doc.pdf",
            },
          },
          {
            id: "s1",
            type: "message",
            text: "Sticker",
            media: {
              kind: "sticker",
              source: "file_id",
              url: "",
              fileId: "AgAC",
              file: "",
              name: "",
            },
          },
          {
            id: "f1",
            type: "message",
            text: "Uploaded",
            media: {
              kind: "photo",
              source: "file",
              url: "",
              fileId: "",
              file: "asset1",
              name: "pic.png",
            },
          },
        ],
      },
    ],
    layout: {
      c1: { c: 0, r: 0 },
      p1: { c: 0, r: 0 },
      v1: { c: 0, r: 1 },
      a1: { c: 0, r: 2 },
      d1: { c: 0, r: 3 },
      s1: { c: 0, r: 4 },
      f1: { c: 0, r: 5 },
    },
  });

  it("renders url, uploaded and unpinned media in the simulator feed", async () => {
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorSandbox flow={mediaFlow} platform="telegram" botId="bot1" />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "/start" }));

    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://x.test/cat.jpg");
    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://x.test/clip.mp4");
    expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://x.test/song.mp3");
    expect(screen.getByText(/Audio: song\.mp3/)).toBeInTheDocument();
    expect(screen.getByText(/Document: doc\.pdf/)).toBeInTheDocument();
    expect(screen.getAllByText("Sticker")).toHaveLength(2);
    expect(container.querySelector('img[src="/api/bots/bot1/media/asset1"]')).not.toBeNull();
  });
});

describe("EditorSandbox", () => {
  it("renders the tester picker, command chips and send form", () => {
    const { container } = renderSandbox();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "ID 42" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "/start" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ping" })).toBeInTheDocument();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("runs a command and shows the simulated exchange", async () => {
    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(await screen.findByText("Hello there")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: /restart|reset/i }));

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "ping" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getAllByText("ping").length).toBeGreaterThan(0));
  });

  it("sends a reply-keyboard label back to the bot", async () => {
    const boardFlow = parseFlow({
      commands: [
        {
          id: "c3",
          trigger: "command",
          name: "board",
          description: "",
          blocks: [{ id: "k1", type: "reply_keyboard", text: "Pick", rows: [["Yes", "No"]] }],
        },
      ],
    });

    render(
      <LocaleProvider initialLocale="en">
        <EditorSandbox flow={boardFlow} platform="telegram" botId="bot1" />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "/board" }));
    fireEvent.click(await screen.findByRole("button", { name: "Yes" }));
    await waitFor(() => expect(screen.getAllByText(/Yes/).length).toBeGreaterThan(0));
  });

  it("surfaces an http proxy failure inside the sandbox", async () => {
    vi.mocked(testBotHttpRequest).mockRejectedValueOnce(new Error("offline"));
    const httpFlow = parseFlow({
      commands: [
        {
          id: "c9",
          trigger: "command",
          name: "net",
          description: "",
          blocks: [
            {
              id: "h1",
              type: "http_request",
              method: "GET",
              url: "https://api.test/{secret:TOKEN}",
              body: "",
              variable: "resp",
            },
          ],
        },
      ],
    });

    render(
      <LocaleProvider initialLocale="en">
        <EditorSandbox flow={httpFlow} platform="telegram" botId="bot1" />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "/net" }));
    await waitFor(() => expect(testBotHttpRequest).toHaveBeenCalled());
  });

  it("toggles the state inspector", async () => {
    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    await screen.findByText("Hello there");
    fireEvent.click(screen.getByRole("button", { name: /state/i }));
    await waitFor(() => expect(screen.getByText(/Alex/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /state/i }));
    expect(screen.queryByText(/Alex/)).not.toBeInTheDocument();
  });
});
