import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "sonner";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { widgetCopy } from "@/lib/i18n/widget-copy";
import { parseFlow } from "@/lib/flow";

const routerState = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  params: {} as Record<string, string>,
  navigate: vi.fn(),
}));

vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  const Link = ({
    to,
    children,
    ...rest
  }: {
    to?: unknown;
    children?: React.ReactNode;
  } & Record<string, unknown>) =>
    React.createElement("a", { href: typeof to === "string" ? to : "#", ...rest }, children);

  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      options,
      useRouteContext: () => routerState.context,
      useParams: () => routerState.params,
    }),
    Link,
    useNavigate: () => routerState.navigate,
    useRouter: () => ({ invalidate: vi.fn() }),
    useSearch: () => ({}),
    redirect: vi.fn(),
    Outlet: () => null,
    rootRouteId: "root",
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/components/MailButton", () => ({ MailButton: () => null }));

vi.mock("@/lib/realtime/client", () => ({
  subscribeRealtime: vi.fn(() => () => {}),
  publishPresence: vi.fn(),
}));

vi.mock("@/lib/bots", () => ({
  getBot: vi.fn(),
  saveBotFlow: vi.fn(),
  renameBot: vi.fn(),
  downloadBotCode: vi.fn(),
}));

vi.mock("@/lib/hosting", () => ({
  getBotHosting: vi.fn(),
  getBotHostingHistory: vi.fn(async () => ({ samples: [] })),
  startBotHosting: vi.fn(),
  stopBotHosting: vi.fn(),
}));

vi.mock("@/lib/user-templates", () => ({
  saveBotAsTemplate: vi.fn(),
}));

import * as botsApi from "@/lib/bots";
import * as hostingApi from "@/lib/hosting";
import { Route } from "@/routes/_authenticated/bots.$id";

const flow = parseFlow({
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "Begin",
      blocks: [{ id: "m1", type: "message", text: "Hi" }],
    },
  ],
  standaloneBlocks: [{ id: "s1", type: "delay", seconds: 1 }],
});

const bot = {
  id: "b1",
  user_id: "u1",
  name: "Alpha",
  platform: "telegram",
  username: null,
  flow,
  is_active: false,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  role: "owner" as const,
};

const hosting = {
  status: "stopped",
  pid: null,
  startedAt: null,
  stoppedAt: null,
  lastError: null,
  versionId: null,
  mode: "polling",
  restarts: 0,
  health: null,
  versionName: null,
  tokenName: "BOT_TOKEN",
  tokenConfigured: true,
  logTail: "",
  alerts: [],
};

function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Editor = Route.options.component;
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{Editor ? <Editor /> : null}</LocaleProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  routerState.params = { id: "b1" };
  routerState.context = {
    user: { id: "u1", display_name: "Ada", email: "user@example.com" },
  };
  vi.mocked(botsApi.getBot).mockResolvedValue(bot);
  vi.mocked(botsApi.saveBotFlow).mockResolvedValue({ ok: true } as never);
  vi.mocked(hostingApi.getBotHosting).mockResolvedValue(hosting as never);
});

describe("Bot editor page", () => {
  it("loads the bot and renders the canvas, palette and command", async () => {
    renderEditor();

    expect((await screen.findAllByText("Alpha")).length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue("start")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.editor.saved })).toBeDisabled();
    expect(screen.getAllByText("Hi").length).toBeGreaterThan(0);
  });

  it("saves the flow and opens the hosting dialog", async () => {
    renderEditor();

    const description = await screen.findByPlaceholderText(en.editor.descriptionPlaceholder);
    fireEvent.change(description, { target: { value: "Updated description" } });
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());

    fireEvent.click((await screen.findAllByRole("button", { name: en.editor.hosting.button }))[0]!);
    expect(await screen.findByText(en.editor.hosting.title)).toBeInTheDocument();
  });

  it("shows the not-found state for an unknown bot", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(null as never);
    renderEditor();
    expect(await screen.findByText(en.editor.botNotFound)).toBeInTheDocument();
  });

  it("copies the iframe embed HTML and links to the preview", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderEditor();
    await screen.findAllByText("Alpha");

    const copy = widgetCopy("en");
    fireEvent.click(screen.getByRole("button", { name: copy.embed }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const snippet = writeText.mock.calls[0]![0] as string;
    expect(snippet).toContain("<iframe ");
    expect(snippet).toContain("/embed/b1?locale=en");
    expect(snippet).toContain("</iframe>");
    expect(toast.success).toHaveBeenCalledWith(copy.copied);

    const open = screen.getByRole("link", { name: copy.open });
    expect(open).toHaveAttribute("href", "/preview/b1");
    expect(open).toHaveAttribute("target", "_blank");
  });

  it("reports a failed embed copy instead of crashing", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("clipboard blocked"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderEditor();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: widgetCopy("en").embed }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(widgetCopy("en").copyFailed));
  });
});
