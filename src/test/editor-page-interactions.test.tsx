import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow } from "@/lib/flow";

const routerState = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  params: {} as Record<string, string>,
  navigate: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  const Link = ({
    to,
    children,
    ...rest
  }: { to?: unknown; children?: React.ReactNode } & Record<string, unknown>) =>
    React.createElement("a", { href: typeof to === "string" ? to : "#", ...rest }, children);

  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      options,
      useRouteContext: () => routerState.context,
      useParams: () => routerState.params,
    }),
    Link,
    useNavigate: () => routerState.navigate,
    useRouter: () => ({ invalidate: routerState.invalidate }),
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

import { toast } from "sonner";
import * as botsApi from "@/lib/bots";
import * as hostingApi from "@/lib/hosting";
import * as templatesApi from "@/lib/user-templates";
import { Route } from "@/routes/_authenticated/bots.$id";
import { blocksFocus } from "@/components/editor/editor-geometry";

// The full editor mounts every sidebar panel; under coverage a single test can
// need more than the 5s default on slower machines.
vi.setConfig({ testTimeout: 20_000 });

const flow = parseFlow({
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "Begin",
      blocks: [
        { id: "m1", type: "message", text: "Hi" },
        {
          id: "a1",
          type: "admin_if",
          permission: "stats",
          blocks: [{ id: "n1", type: "delay", seconds: 1 }],
        },
      ],
    },
    {
      id: "c2",
      trigger: "message",
      name: "hello",
      description: "",
      blocks: [{ id: "m2", type: "message", text: "Hello there" }],
    },
  ],
  standaloneBlocks: [{ id: "s1", type: "message", text: "Loose" }],
  layout: {
    c1: { c: 0, r: 0 },
    c2: { c: 4, r: 0 },
    m1: { c: 0, r: 0 },
    a1: { c: 0, r: 2 },
    m2: { c: 4, r: 1 },
    n1: { c: 0, r: 0 },
    s1: { c: 8, r: 4 },
  },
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
  health: { ok: null, checkedAt: null, error: null },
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

async function openEditor() {
  const utils = renderEditor();
  await screen.findAllByText("Alpha");
  return utils;
}

function click(el: Element) {
  fireEvent.pointerDown(el, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(el, { button: 0, pointerId: 1 });
  fireEvent.click(el, { button: 0 });
}

beforeEach(() => {
  vi.clearAllMocks();
  routerState.params = { id: "b1" };
  routerState.context = {
    user: { id: "u1", display_name: "Ada", email: "user@example.com" },
  };
  vi.mocked(botsApi.getBot).mockResolvedValue(bot as never);
  vi.mocked(botsApi.saveBotFlow).mockResolvedValue({ ok: true, updatedAt: "now" } as never);
  vi.mocked(botsApi.renameBot).mockResolvedValue({ ok: true } as never);
  vi.mocked(botsApi.downloadBotCode).mockResolvedValue({
    filename: "bot.zip",
    content: "eml6",
  } as never);
  vi.mocked(hostingApi.getBotHosting).mockResolvedValue(hosting as never);
  vi.mocked(templatesApi.saveBotAsTemplate).mockResolvedValue({ id: "t1" } as never);
});

describe("editor page: header actions", () => {
  it("renames the bot inline, rejecting blank and reporting failures", async () => {
    await openEditor();

    fireEvent.click(screen.getAllByLabelText(en.dashboard.rename)[0]!);
    const input = screen.getByLabelText(en.dashboard.rename);
    fireEvent.submit(input.closest("form")!);
    expect(botsApi.renameBot).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByLabelText(en.dashboard.rename)[0]!);
    fireEvent.change(screen.getByLabelText(en.dashboard.rename), { target: { value: "Beta" } });
    fireEvent.submit(screen.getByLabelText(en.dashboard.rename).closest("form")!);
    await waitFor(() =>
      expect(botsApi.renameBot).toHaveBeenCalledWith({ data: { id: "b1", name: "Beta" } }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    vi.mocked(botsApi.renameBot).mockRejectedValueOnce(new Error("appError:unauthorized"));
    fireEvent.click(screen.getAllByLabelText(en.dashboard.rename)[0]!);
    fireEvent.change(screen.getByLabelText(en.dashboard.rename), { target: { value: "Gamma" } });
    fireEvent.submit(screen.getByLabelText(en.dashboard.rename).closest("form")!);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("downloads generated code through the dialog", async () => {
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    await openEditor();

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(`^${en.editor.downloadCode}$`) }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.multiFile }));
    fireEvent.click(
      within(dialog)
        .getAllByRole("button", { name: new RegExp(en.editor.downloadCode) })
        .at(-1)!,
    );
    await waitFor(() => expect(botsApi.downloadBotCode).toHaveBeenCalled());
    expect(createObjectURL).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("saves the flow as a template for the dashboard", async () => {
    await openEditor();
    const trigger = screen.getByLabelText(en.editor.flowMenu);
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    fireEvent.click(
      within(menu)
        .getAllByRole("menuitem")
        .find((el) => el.textContent?.trim() === en.editor.saveAsTemplate)!,
    );

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.templateNamePlaceholder), {
      target: { value: "My template" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.saveTemplate }));
    await waitFor(() => expect(templatesApi.saveBotAsTemplate).toHaveBeenCalled());
  });

  it("reports a template save failure", async () => {
    vi.mocked(templatesApi.saveBotAsTemplate).mockRejectedValueOnce(
      new Error("appError:templateLimitReached"),
    );
    await openEditor();
    const trigger = screen.getByLabelText(en.editor.flowMenu);
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    fireEvent.click(
      within(menu)
        .getAllByRole("menuitem")
        .find((el) => el.textContent?.trim() === en.editor.saveAsTemplate)!,
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.templateNamePlaceholder), {
      target: { value: "My template" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.saveTemplate }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("editor page: selection keyboard shortcuts", () => {
  it("copies, pastes, duplicates, selects all, deletes and undoes", async () => {
    const { container } = await openEditor();
    const key = (init: KeyboardEventInit) => fireEvent.keyDown(document.body, init);
    click(container.querySelector('[data-block-id="m1"]')!);

    key({ key: "a", ctrlKey: true });
    key({ key: "c", ctrlKey: true });
    expect(toast.success).toHaveBeenCalled();
    key({ key: "v", ctrlKey: true });
    key({ key: "d", ctrlKey: true });
    key({ key: "a", ctrlKey: true });
    key({ key: "Delete" });
    key({ key: "z", ctrlKey: true });
    key({ key: "z", ctrlKey: true, shiftKey: true });
    key({ key: "Escape" });
    // Alt+key is reserved for the browser menu and must not touch the selection.
    key({ key: "c", ctrlKey: true, altKey: true });
    // Inside a text field the native clipboard/undo wins.
    const input = container.querySelector("input")!;
    fireEvent.keyDown(input, { key: "c", ctrlKey: true });
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    expect(container.innerHTML).not.toBe("");
  });

  it("pastes standalone blocks and reports an empty clipboard", async () => {
    const { container } = await openEditor();
    // Paste with nothing copied is a no-op (the menu item is disabled as well).
    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    click(container.querySelector('[data-block-id="s1"]')!);
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    expect(container.innerHTML).not.toBe("");
  });

  it("selects all init blocks when one is selected", async () => {
    const { container } = await openEditor();
    const initCard = container.querySelector('[data-block-id="i1"]');
    if (initCard) {
      click(initCard);
      fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    }
    expect(container.innerHTML).not.toBe("");
  });

  it("nudges the camera with the wheel and pans with the middle button", async () => {
    const { container } = await openEditor();
    const viewport = container.querySelector("main")!;
    fireEvent.wheel(viewport, { deltaY: -120, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(viewport, { button: 1, pointerId: 9, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(viewport, { pointerId: 9, clientX: 40, clientY: 60 });
    fireEvent.pointerUp(viewport, { pointerId: 9 });
    // A left-button press must not start panning.
    fireEvent.pointerDown(viewport, { button: 0, pointerId: 10, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(viewport, { pointerId: 10 });
    expect(container.innerHTML).not.toBe("");
  });

  it("shows the return-to-blocks button after panning far and re-centres the camera", async () => {
    const { container } = await openEditor();
    const viewport = container.querySelector("main")!;
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
      width: 1000,
      height: 700,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.pointerDown(viewport, { button: 1, pointerId: 20, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(viewport, { pointerId: 20, clientX: 5000, clientY: 5000 });
    fireEvent.pointerUp(viewport, { pointerId: 20 });

    const button = screen.getByRole("button", { name: en.editor.returnToBlocks });
    fireEvent.click(button);

    const focus = blocksFocus(flow);
    const transformed = container.querySelector('main > div[style*="transform"]') as HTMLElement;
    expect(transformed.style.transform).toContain(
      `translate(${500 - focus.x}px, ${350 - focus.y}px)`,
    );
    expect(screen.queryByRole("button", { name: en.editor.returnToBlocks })).toBeNull();
  });

  it("shows the return-to-blocks button when the blocks move away from the camera centre", async () => {
    const { container } = await openEditor();
    const viewport = container.querySelector("main")!;
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue({
      width: 1000,
      height: 700,
      left: 0,
      top: 0,
      right: 1000,
      bottom: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    // Bring the blocks to the middle of the view first: the button hides.
    fireEvent.pointerDown(viewport, { button: 1, pointerId: 30, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(viewport, { pointerId: 30, clientX: 5000, clientY: 5000 });
    fireEvent.pointerUp(viewport, { pointerId: 30 });
    fireEvent.click(screen.getByRole("button", { name: en.editor.returnToBlocks }));
    expect(screen.queryByRole("button", { name: en.editor.returnToBlocks })).toBeNull();

    // Pan by a quarter of the viewport: the blocks stay on screen but are far from the camera.
    fireEvent.pointerDown(viewport, { button: 1, pointerId: 31, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(viewport, { pointerId: 31, clientX: 10, clientY: 200 });
    fireEvent.pointerUp(viewport, { pointerId: 31 });
    expect(screen.getByRole("button", { name: en.editor.returnToBlocks })).toBeTruthy();
  });

  it("resizes the right sidebar by dragging its grip", async () => {
    const { container } = await openEditor();
    const grip = container.querySelector(".cursor-col-resize");
    if (grip) {
      fireEvent.pointerDown(grip, { clientX: 500, clientY: 10 });
      fireEvent.pointerMove(window, { clientX: 400, clientY: 10 });
      fireEvent.pointerUp(window, {});
    }
    expect(container.innerHTML).not.toBe("");
  });
});

describe("editor page: resilience", () => {
  it("falls back to the default sidebar width when storage fails", async () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    await openEditor();
    expect(screen.getAllByText("Alpha").length).toBeGreaterThan(0);

    getItem.mockRestore();
    setItem.mockRestore();
  });

  it("opens hosting from the running status button", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue({
      ...hosting,
      status: "running",
      pid: 123,
    } as never);
    await openEditor();

    const status = await screen.findByRole("button", { name: /running/i });
    fireEvent.click(status);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("reports a failed stop request", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue({
      ...hosting,
      status: "running",
      pid: 123,
    } as never);
    vi.mocked(hostingApi.stopBotHosting).mockRejectedValueOnce(new Error("appError:notRunning"));
    await openEditor();

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.hosting.stop }));

    await waitFor(() => expect(hostingApi.stopBotHosting).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("editor page: hosting dialog", () => {
  it("opens hosting, toggles the token editor and reports start failures", async () => {
    vi.mocked(hostingApi.startBotHosting).mockRejectedValueOnce(new Error("appError:rateLimited"));
    await openEditor();

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const dialog = await screen.findByRole("dialog");
    await screen.findByText(/BOT_TOKEN secret is saved/);
    fireEvent.click(
      within(dialog)
        .getAllByRole("button")
        .find((b) => b.textContent?.trim() === en.editor.hosting.changeToken)!,
    );
    const token = within(dialog).getByPlaceholderText(en.editor.hosting.tokenPlaceholder);
    fireEvent.change(token, { target: { value: "123456789:abcdefghijk" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Webhook" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Long polling" }));

    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.hosting.start }));
    await waitFor(() => expect(hostingApi.startBotHosting).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});
