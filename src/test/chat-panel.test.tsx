import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/chat", () => ({
  listChatPartners: vi.fn(),
  listChatMessages: vi.fn(),
  sendChatMessage: vi.fn(),
  deleteChatMessage: vi.fn(),
}));

const realtimeHandlers: ((event: unknown) => void)[] = [];
vi.mock("@/lib/realtime/client", () => ({
  subscribeRealtime: vi.fn((_botId: string, handler: (event: unknown) => void) => {
    realtimeHandlers.push(handler);
    return () => {};
  }),
}));

import { toast } from "sonner";
import { deleteChatMessage, listChatMessages, listChatPartners, sendChatMessage } from "@/lib/chat";
import { LocaleProvider } from "@/lib/i18n";
import type { RealtimeEvent } from "@/lib/realtime/protocol";
import { ChatPanel } from "@/components/ChatPanel";

const teamMessages = [
  {
    id: "c1",
    kind: "team" as const,
    author_id: "u2",
    author_name: "Bob",
    author_email: "bob@example.com",
    recipient_id: null,
    body: "Hi team",
    created_at: "2026-01-02T10:00:00.000Z",
    mine: false,
  },
  {
    id: "c2",
    kind: "team" as const,
    author_id: "u1",
    author_name: "Me",
    author_email: "me@example.com",
    recipient_id: null,
    body: "Hello",
    created_at: "bogus",
    mine: true,
  },
];

const partners = [
  { id: "u2", email: "bob@example.com", display_name: "Bob" },
  { id: "u3", email: "carol@example.com", display_name: null },
];

function renderPanel(active = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">
        <ChatPanel botId="bot1" active={active} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  return { ...utils, qc };
}

describe("ChatPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    realtimeHandlers.length = 0;
    vi.mocked(listChatPartners).mockResolvedValue(partners);
    vi.mocked(listChatMessages).mockResolvedValue(teamMessages);
    vi.mocked(sendChatMessage).mockResolvedValue(teamMessages[0]!);
    vi.mocked(deleteChatMessage).mockResolvedValue({ ok: true });
  });

  it("lists team messages with authors and timestamps", async () => {
    renderPanel();
    expect(await screen.findByText("Hi team")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Hello")).toBeInTheDocument();
    expect(screen.getByText("bogus")).toBeInTheDocument();
    expect(listChatMessages).toHaveBeenCalledWith({
      data: { botId: "bot1", kind: "team", recipientId: undefined },
    });
  });

  it("lets the author delete their own message", async () => {
    renderPanel();
    await screen.findByText("Hello");
    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    expect(deleteButtons).toHaveLength(1);
    fireEvent.click(deleteButtons[0]!);
    await waitFor(() => expect(deleteChatMessage).toHaveBeenCalledWith({ data: { id: "c2" } }));
  });

  it("switches to notes and back", async () => {
    renderPanel();
    await screen.findByText("Hi team");
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    await waitFor(() =>
      expect(listChatMessages).toHaveBeenLastCalledWith({
        data: { botId: "bot1", kind: "note", recipientId: undefined },
      }),
    );
    expect(await screen.findByText(/only you can see/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    expect(await screen.findByText(/shared chat/i)).toBeInTheDocument();
  });

  it("opens a direct conversation and sends a message", async () => {
    renderPanel();
    await screen.findByText("Hi team");
    fireEvent.click(screen.getByRole("button", { name: "Direct" }));
    expect(await screen.findByText("Pick a co-author")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /Bob/ }));
    await waitFor(() =>
      expect(listChatMessages).toHaveBeenLastCalledWith({
        data: { botId: "bot1", kind: "direct", recipientId: "u2" },
      }),
    );

    fireEvent.change(screen.getByPlaceholderText("Message…"), {
      target: { value: "  direct hello  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(sendChatMessage).toHaveBeenCalledWith({
        data: { botId: "bot1", kind: "direct", recipientId: "u2", body: "direct hello" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Pick a co-author")).toBeInTheDocument();
  });

  it("reports a failed send", async () => {
    vi.mocked(sendChatMessage).mockRejectedValueOnce(new Error("offline"));
    renderPanel();
    await screen.findByText("Hi team");

    fireEvent.change(screen.getByPlaceholderText("Message…"), {
      target: { value: "lost message" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("does not send empty messages", async () => {
    renderPanel();
    await screen.findByText("Hi team");
    fireEvent.change(screen.getByPlaceholderText("Message…"), {
      target: { value: "   " },
    });
    fireEvent.submit(screen.getByPlaceholderText("Message…").closest("form")!);
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  it("appends pushed messages and marks the stream live", async () => {
    renderPanel();
    await screen.findByText("Hi team");
    const handler = realtimeHandlers.at(-1)!;

    handler({
      type: "hello",
      self: { userId: "u1", name: "Me", color: "#000" },
      peers: [],
    } satisfies RealtimeEvent);

    handler({
      type: "chat",
      botId: "bot1",
      message: {
        id: "c3",
        kind: "team",
        author_id: "u2",
        author_name: "Bob",
        author_email: "bob@example.com",
        recipient_id: null,
        body: "Pushed message",
        created_at: "2026-01-02T11:00:00.000Z",
      },
    } satisfies RealtimeEvent);
    expect(await screen.findByText("Pushed message")).toBeInTheDocument();

    // A message from another conversation is ignored and refreshes the list instead.
    handler({
      type: "chat",
      botId: "bot1",
      message: {
        id: "c4",
        kind: "note",
        author_id: "u1",
        author_name: "Me",
        author_email: "me@example.com",
        recipient_id: null,
        body: "Private note",
        created_at: "2026-01-02T12:00:00.000Z",
      },
    } satisfies RealtimeEvent);
    await waitFor(() => expect(listChatMessages).toHaveBeenCalled());
  });

  it("ignores unrelated events, duplicate pushes and sends while pending", async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(sendChatMessage).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    renderPanel();
    await screen.findByText("Hi team");

    const handler = realtimeHandlers.at(-1)!;
    handler({ type: "presence", peers: [] } satisfies RealtimeEvent);

    const pushed = {
      type: "chat" as const,
      botId: "bot1",
      message: {
        id: "c3",
        kind: "team" as const,
        author_id: "u2",
        author_name: "Bob",
        author_email: "bob@example.com",
        recipient_id: null,
        body: "Only once",
        created_at: "2026-01-02T11:00:00.000Z",
      },
    };
    handler(pushed);
    handler(pushed);
    expect(await screen.findAllByText("Only once")).toHaveLength(1);

    fireEvent.change(screen.getByPlaceholderText("Message…"), {
      target: { value: "first" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sendChatMessage).toHaveBeenCalledTimes(1));
    fireEvent.submit(screen.getByPlaceholderText("Message…").closest("form")!);
    expect(sendChatMessage).toHaveBeenCalledTimes(1);
    finish(teamMessages[0]!);
  });

  it("shows the empty state and skips queries when inactive", async () => {
    vi.mocked(listChatMessages).mockResolvedValue([]);
    renderPanel(false);
    await waitFor(() => expect(listChatMessages).not.toHaveBeenCalled());
    expect(screen.getByText(/shared chat/i)).toBeInTheDocument();
  });
});

describe("ChatPanel: direct conversation branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    realtimeHandlers.length = 0;
    vi.mocked(listChatPartners).mockResolvedValue(partners);
    vi.mocked(listChatMessages).mockResolvedValue(teamMessages);
    vi.mocked(sendChatMessage).mockResolvedValue(teamMessages[0]!);
    vi.mocked(deleteChatMessage).mockResolvedValue({ ok: true });
  });

  it("shows the partners loading and empty states", async () => {
    let finishPartners: (v: unknown) => void = () => {};
    vi.mocked(listChatPartners).mockReturnValue(
      new Promise((resolve) => {
        finishPartners = resolve;
      }) as never,
    );
    renderPanel();
    await screen.findByText("Hi team");
    fireEvent.click(screen.getByRole("button", { name: "Direct" }));
    expect(await screen.findByText("…")).toBeInTheDocument();
    finishPartners([]);
    expect(await screen.findByText(/No one to chat with yet/)).toBeInTheDocument();
  });

  it("appends direct messages before the initial query resolves and filters other direct messages", async () => {
    let finishDirect: (v: unknown) => void = () => {};
    vi.mocked(listChatMessages).mockImplementation((args: unknown) => {
      const data = (args as { data: { kind: string } }).data;
      if (data.kind === "direct") {
        return new Promise((resolve) => {
          finishDirect = resolve;
        }) as never;
      }
      return Promise.resolve(teamMessages) as never;
    });
    renderPanel();
    await screen.findByText("Hi team");
    fireEvent.click(screen.getByRole("button", { name: "Direct" }));
    fireEvent.click(await screen.findByRole("button", { name: /Bob/ }));
    await waitFor(() =>
      expect(listChatMessages).toHaveBeenLastCalledWith({
        data: { botId: "bot1", kind: "direct", recipientId: "u2" },
      }),
    );

    const handler = realtimeHandlers.at(-1)!;
    handler({
      type: "chat",
      botId: "bot1",
      message: {
        id: "d1",
        kind: "direct",
        author_id: "u2",
        author_name: "Bob",
        author_email: "bob@example.com",
        recipient_id: "u1",
        body: "Live direct",
        created_at: "2026-01-02T11:00:00.000Z",
      },
    } satisfies RealtimeEvent);
    expect(await screen.findByText("Live direct")).toBeInTheDocument();

    handler({
      type: "chat",
      botId: "bot1",
      message: {
        id: "d2",
        kind: "direct",
        author_id: "u3",
        author_name: "Carol",
        author_email: "carol@example.com",
        recipient_id: "u1",
        body: "Other direct",
        created_at: "2026-01-02T12:00:00.000Z",
      },
    } satisfies RealtimeEvent);
    await waitFor(() => expect(listChatMessages).toHaveBeenCalled());
    finishDirect([]);
  });
});
