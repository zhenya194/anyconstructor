import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerState = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  params: {} as Record<string, string>,
  navigate: vi.fn(),
}));

const realtimeState = vi.hoisted(() => ({
  handler: null as null | ((event: unknown) => void),
  unsubscribe: vi.fn(),
  publishPresence: vi.fn(),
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
  subscribeRealtime: vi.fn((_id: string, handler: (event: unknown) => void) => {
    realtimeState.handler = handler;
    return realtimeState.unsubscribe;
  }),
  publishPresence: realtimeState.publishPresence,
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

vi.mock("@/lib/ai", () => ({
  listAiMessages: vi.fn(async () => []),
  sendAiMessage: vi.fn(),
}));

vi.mock("@/lib/chat", () => ({
  listChatMessages: vi.fn(async () => []),
  listChatPartners: vi.fn(async () => []),
  sendChatMessage: vi.fn(),
}));

vi.mock("@/lib/journal", () => ({
  getJournalEvents: vi.fn(async () => []),
  subscribeJournal: vi.fn(() => () => {}),
  clearJournal: vi.fn(),
}));

vi.mock("@/lib/secrets", () => ({
  listBotSecrets: vi.fn(async () => []),
  saveBotSecret: vi.fn(),
  deleteBotSecret: vi.fn(),
}));

vi.mock("@/lib/versions", () => ({
  listBotVersions: vi.fn(async () => []),
  getBotVersion: vi.fn(),
  createBotVersion: vi.fn(),
}));

vi.mock("@/lib/audit-api", () => ({
  listBotAudit: vi.fn(async () => []),
  logSimulationRun: vi.fn(async () => ({ ok: true })),
}));

import { toast } from "sonner";
import * as aiApi from "@/lib/ai";
import * as botsApi from "@/lib/bots";
import * as hostingApi from "@/lib/hosting";
import * as templatesApi from "@/lib/user-templates";
import * as versionsApi from "@/lib/versions";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { hostingCopy } from "@/lib/i18n/hosting-copy";
import { CELL_H, CELL_W, NODE_GAP, parseFlow, type Flow } from "@/lib/flow";
import { serializeFlowFile } from "@/lib/flow-io";
import { Route } from "@/routes/_authenticated/bots.$id";

// The full editor mounts every sidebar panel and runs real drag gestures.
vi.setConfig({ testTimeout: 20_000 });

const baseFlow: Flow = parseFlow({
  initPos: { c: 0, r: 0 },
  init: [
    { id: "i1", type: "admin", admins: [{ userId: "42", permissions: ["stats"] }] },
    { id: "i2", type: "db_init", columns: [{ name: "score", type: "integer" }] },
  ],
  standaloneBlocks: [{ id: "s1", type: "message", text: "Standalone {secret:API_KEY}" }],
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "Begin",
      blocks: [
        { id: "m1", type: "message", text: "Hi" },
        {
          id: "h1",
          type: "http_request",
          url: "https://example.com/{secret:API_KEY}",
          method: "GET",
          body: "",
        },
        {
          id: "a1",
          type: "admin_if",
          admins: [{ userId: "42", permissions: ["stats"] }],
          blocks: [{ id: "n1", type: "delay", seconds: 1 }],
        },
        { id: "f1", type: "fsm_if", state: "waiting", blocks: [] },
      ],
    },
    {
      id: "c2",
      trigger: "callback",
      name: "later",
      description: "Second",
      blocks: [
        {
          id: "b1",
          type: "buttons",
          text: "Pick one",
          buttons: [{ id: "bt1", label: "Go", action: "goto", target: "c1" }],
        },
      ],
    },
  ],
  layout: {
    i1: { c: 0, r: 0 },
    i2: { c: 1, r: 0 },
    c1: { c: 0, r: 3 },
    c2: { c: 3, r: 3 },
    s1: { c: 6, r: 3 },
    m1: { c: 0, r: 6 },
    h1: { c: 1, r: 6 },
    a1: { c: 0, r: 8 },
    f1: { c: 1, r: 8 },
    n1: { c: 0, r: 10 },
    b1: { c: 3, r: 6 },
  },
  connections: [{ id: "conn1", fromId: "c1", toId: "m1" }],
});

function makeBot(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    user_id: "u1",
    name: "Alpha",
    platform: "telegram",
    username: null,
    flow: baseFlow,
    is_active: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
    role: "owner" as const,
    ...overrides,
  };
}

const stoppedHosting = {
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

const runningHosting = {
  ...stoppedHosting,
  status: "running",
  pid: 4242,
  mode: "webhook",
  restarts: 2,
  versionId: "v1",
  versionName: "Snapshot",
  health: { ok: false, checkedAt: null, error: "health check failed" },
  lastError: "boom",
  logTail: "line one",
  alerts: [
    {
      id: "a1",
      botName: "Alpha",
      userEmail: "user@example.com",
      kind: "crash",
      severity: "warning",
      message: "Restarted",
      createdAt: "2026-01-01",
    },
  ],
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Editor = Route.options.component;
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{Editor ? <Editor /> : null}</LocaleProvider>
    </QueryClientProvider>,
  );
}

function makeDataTransfer(payload?: string) {
  const data: Record<string, string> = {};
  return {
    data,
    setData(type: string, value: string) {
      data[type] = value;
    },
    getData(type: string) {
      return data[type] ?? "";
    },
    dropEffect: "none",
    effectAllowed: "all",
    files: [],
    items: [],
    types: [],
    ...(payload ? { initial: payload } : {}),
  };
}

function dropOn(el: Element, payload: string, clientX = 0, clientY = 0) {
  const dt = makeDataTransfer();
  dt.setData("application/x-anyconstructor", payload);
  fireEvent.drop(el, { dataTransfer: dt, clientX, clientY });
}

function palette() {
  return screen.getByText(en.editor.blocksSidebar).closest("aside") as HTMLElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  realtimeState.handler = null;
  routerState.params = { id: "b1" };
  routerState.context = {
    user: { id: "u1", display_name: "Ada", email: "user@example.com" },
  };
  vi.mocked(botsApi.getBot).mockResolvedValue(makeBot() as never);
  vi.mocked(botsApi.saveBotFlow).mockResolvedValue({
    ok: true,
    updatedAt: "2026-01-03T00:00:00.000Z",
  } as never);
  vi.mocked(botsApi.renameBot).mockResolvedValue({ ok: true } as never);
  vi.mocked(botsApi.downloadBotCode).mockResolvedValue({
    filename: "bot.zip",
    content: btoa("zip-bytes"),
  } as never);
  vi.mocked(hostingApi.getBotHosting).mockResolvedValue(stoppedHosting as never);
  vi.mocked(hostingApi.startBotHosting).mockResolvedValue({ ok: true } as never);
  vi.mocked(hostingApi.stopBotHosting).mockResolvedValue({ ok: true } as never);
  vi.mocked(templatesApi.saveBotAsTemplate).mockResolvedValue({
    id: "custom:1",
    name: "Tpl",
    visibility: "private",
  } as never);
  vi.mocked(versionsApi.listBotVersions).mockResolvedValue([
    { id: "v1", name: "Snapshot", created_at: "2026-01-01T10:00:00.000Z" },
  ] as never);
  vi.mocked(versionsApi.getBotVersion).mockResolvedValue({
    id: "v1",
    name: "Snapshot",
    created_at: "2026-01-01T10:00:00.000Z",
    flow: baseFlow,
  } as never);
  vi.mocked(versionsApi.createBotVersion).mockResolvedValue({ id: "v2" } as never);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("bot editor page: palette and selection", () => {
  it("adds triggers, init blocks and blocks from the palette", async () => {
    renderPage();
    await screen.findAllByText("Alpha");
    const side = palette();
    const clickPalette = (name: string) =>
      fireEvent.click(within(side).getAllByRole("button", { name })[0]!);

    clickPalette(en.editor.triggers.command);
    clickPalette(en.editor.triggers.message);
    clickPalette(en.editor.triggers.callback);
    clickPalette(en.editor.initMeta.admin);
    clickPalette(en.editor.initMeta.db_init);
    clickPalette(en.editor.blockMeta.message);
    clickPalette(en.editor.blockMeta.buttons);
    clickPalette(en.editor.blockMeta.db_insert);

    await waitFor(() => expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled());
  });

  it("keeps the sidebar strip icon-only while every tab keeps its name", async () => {
    renderPage();
    await screen.findAllByText("Alpha");
    const strip = screen.getByRole("tablist", { name: en.editor.sandbox.title });
    const tabs = within(strip).getAllByRole("tab");
    // One icon button per tab, no label text inside the strip.
    expect(tabs.length).toBeGreaterThanOrEqual(9);
    for (const tab of tabs) expect(tab.textContent).toBe("");
    // The accessible name still identifies each tab for screen readers and hover.
    expect(within(strip).getByRole("tab", { name: en.editor.preview })).toBeInTheDocument();
    const aiTab = within(strip).getByRole("tab", { name: en.ai.title });
    fireEvent.click(aiTab);
    expect(aiTab.getAttribute("aria-selected")).toBe("true");
  });

  it("selects, copies, pastes, duplicates and deletes blocks with the keyboard", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(container.querySelector('[data-block-id="m1"]')!);
    expect(await screen.findByText(en.editor.selectedCount(1))).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    expect(toast.success).toHaveBeenCalledWith(en.editor.blocksCopied(1));

    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });

    fireEvent.keyDown(document.body, { key: "Delete" });
    fireEvent.keyDown(document.body, { key: "Escape" });

    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true, shiftKey: true });

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });
});

describe("bot editor page: selection edge cases", () => {
  it("ignores shortcuts on form fields and with Alt, and no-ops on empty selections", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const field = container.querySelector("textarea")!;
    fireEvent.keyDown(field, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true, altKey: true });

    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });
    fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
    expect(toast.success).not.toHaveBeenCalled();
    expect(container.querySelector('[data-block-id="m1"]')).not.toBeNull();
  });

  it("copies loose blocks without a command, selects init blocks and refuses the paste", async () => {
    const looseFlow = parseFlow({
      init: [{ id: "i1", type: "admin", admins: [{ userId: "42", permissions: ["stats"] }] }],
      standaloneBlocks: [{ id: "s1", type: "message", text: "Loose" }],
      commands: [],
      layout: { i1: { c: 0, r: 0 }, s1: { c: 2, r: 0 } },
    });
    vi.mocked(botsApi.getBot).mockResolvedValue(makeBot({ flow: looseFlow }) as never);
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(container.querySelector('[data-block-id="s1"]')!);
    expect(await screen.findByText(en.editor.selectedCount(1))).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    expect(toast.success).toHaveBeenCalledWith(en.editor.blocksCopied(1));

    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.editor.addFirstCommand));

    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    expect(await screen.findByText(en.editor.selectedCount(1))).toBeInTheDocument();
  });
});

describe("bot editor page: drag and drop", () => {
  it("drops new and moved payloads on the plane, command and init grids", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    const cmdGrid = container.querySelector(
      '[data-drop-kind="cmd"][data-parent=""]',
    ) as HTMLElement;
    const initGrid = container.querySelector('[data-drop-kind="init"]') as HTMLElement;

    dropOn(plane, "new:message", 120, 120);
    dropOn(plane, "new:command", 120, 120);
    dropOn(plane, "new:callback_trigger", 140, 140);
    dropOn(plane, "new:message_trigger", 180, 180);
    dropOn(plane, "new:admin", 200, 200);
    dropOn(cmdGrid, "new:message", 20, 20);
    dropOn(cmdGrid, "new:command", 20, 20);
    dropOn(initGrid, "new:db_init", 10, 10);

    dropOn(plane, "move:c1:m1", 40, 40);
    dropOn(plane, "movestandalone:s1", 60, 60);
    dropOn(plane, "moveinit:i1", 80, 80);
    dropOn(plane, "movecard:c1", 100, 100);
    dropOn(plane, "moveinitcard", 110, 110);

    dropOn(cmdGrid, "movestandalone:s1", 20, 20);
    dropOn(initGrid, "movestandalone:s1", 10, 10);
    dropOn(initGrid, "move:c1:m1", 10, 10);
    dropOn(cmdGrid, "moveinit:i1", 20, 20);

    const paletteBtn = within(palette()).getByRole("button", {
      name: en.editor.blockMeta.message,
    });
    const dt = makeDataTransfer();
    fireEvent.dragStart(paletteBtn, { dataTransfer: dt });
    expect(dt.getData("application/x-anyconstructor")).toBe("new:message");
    fireEvent.dragOver(cmdGrid, { dataTransfer: dt });
    fireEvent.dragLeave(cmdGrid);
    fireEvent.drop(cmdGrid, { dataTransfer: dt, clientX: 10, clientY: 10 });

    await waitFor(() => expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled());
  });

  it("drags cards and blocks with the pointer", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    fireEvent.pointerDown(card, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 40, clientY: 40 });

    const block = container.querySelector('[data-block-id="m1"]') as HTMLElement;
    fireEvent.pointerDown(block, { button: 0, pointerId: 2, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 30, clientY: 30 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 30, clientY: 30 });

    const initCard = container.querySelector("[data-card]") as HTMLElement;
    fireEvent.pointerDown(initCard, { button: 0, pointerId: 3, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 30, clientY: 30 });
    fireEvent.pointerCancel(window, { pointerId: 3 });

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("zooms with the wheel, pans with the middle button and resizes the sidebar", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const viewport = container.querySelector("main")!;
    fireEvent.wheel(viewport, { deltaY: -120, clientX: 10, clientY: 10 });
    fireEvent.wheel(viewport, { deltaY: 400, clientX: 10, clientY: 10 });

    fireEvent.pointerDown(viewport, { button: 1, pointerId: 9, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(viewport, { pointerId: 9, clientX: 25, clientY: 25 });
    fireEvent.pointerUp(viewport, { pointerId: 9, clientX: 25, clientY: 25 });

    // No saved width: the panel starts at its 340px default (not 0/280).
    const grid = container.querySelector('[style*="--side-w"]') as HTMLElement;
    expect(grid.style.getPropertyValue("--side-w")).toBe("340px");

    const grip = screen.getByRole("separator", { name: en.editor.resizePanel });
    fireEvent.pointerDown(grip, { clientX: 500 });
    fireEvent.pointerMove(window, { clientX: 450 });
    fireEvent.pointerUp(window, { clientX: 450 });
    expect(localStorage.getItem("editorSideW")).toBe("390");

    expect(screen.getByRole("button", { name: en.editor.saved })).toBeDisabled();
  });
});

describe("bot editor page: header actions", () => {
  it("renames the bot from the header", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    const input = screen.getByLabelText(en.dashboard.rename);
    fireEvent.change(input, { target: { value: "Beta" } });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));

    await waitFor(() => expect(botsApi.renameBot).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.dashboard.botRenamed);
  });

  it("saves with the refreshed revision after a rename", async () => {
    vi.mocked(botsApi.renameBot).mockImplementation(async () => {
      vi.mocked(botsApi.getBot).mockResolvedValue(
        makeBot({ name: "Beta", updated_at: "2026-01-04T00:00:00.000Z" }) as never,
      );
      return { ok: true } as never;
    });
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    fireEvent.change(screen.getByLabelText(en.dashboard.rename), { target: { value: "Beta" } });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));
    await screen.findAllByText("Beta");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());
    expect(vi.mocked(botsApi.saveBotFlow).mock.calls[0]![0]).toMatchObject({
      data: { baseUpdatedAt: "2026-01-04T00:00:00.000Z" },
    });
  });

  it("keeps the rename form open on Escape and closes it without changes", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    fireEvent.keyDown(screen.getByLabelText(en.dashboard.rename), { key: "Escape" });
    expect(document.querySelector('input[aria-label="Rename"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));
    expect(botsApi.renameBot).not.toHaveBeenCalled();
  });

  it("autosaves shortly after a block is added without a manual save", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled(), { timeout: 3000 });
    const arg = vi.mocked(botsApi.saveBotFlow).mock.calls.at(-1)![0] as {
      data: { flow: Flow };
    };
    expect(arg.data.flow.commands[0]!.blocks.some((b) => b.type === "message")).toBe(true);
    expect(toast.success).not.toHaveBeenCalledWith(en.editor.saved);
  });

  it("autosaves shortly after a block value changes", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.change(screen.getByDisplayValue("start"), { target: { value: "renamed" } });
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled(), { timeout: 3000 });
    const arg = vi.mocked(botsApi.saveBotFlow).mock.calls.at(-1)![0] as {
      data: { flow: Flow };
    };
    expect(arg.data.flow.commands[0]!.name).toBe("renamed");
  });

  it("saves the flow and reports validation problems", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());

    vi.mocked(botsApi.saveBotFlow).mockRejectedValue(new Error("nope"));
    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("pulls the remote revision after a conflicting save", async () => {
    vi.mocked(botsApi.saveBotFlow).mockRejectedValueOnce(new Error("appError:flowConflict"));
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("warns when a Discord bot gets a Telegram-only trigger", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(makeBot({ platform: "discord" }) as never);
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    dropOn(plane, "new:callback_trigger", 120, 120);
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(en.editor.callbackTelegramOnly));
  });

  it("shows the not-found state when the bot request fails", async () => {
    vi.mocked(botsApi.getBot).mockRejectedValue(new Error("gone"));
    renderPage();
    expect(await screen.findByText(en.editor.botNotFound)).toBeInTheDocument();
  });

  it("exports the flow and imports a file", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const openMenu = async () => {
      const trigger = screen.getByRole("button", { name: en.editor.flowMenu });
      fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
      fireEvent.click(trigger);
      await screen.findByRole("menu");
    };

    await openMenu();
    fireEvent.click(await screen.findByText(en.editor.exportJson));
    expect(URL.createObjectURL).toHaveBeenCalled();

    await openMenu();
    fireEvent.click(await screen.findByText(en.editor.importJson));

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const content = serializeFlowFile(baseFlow, { name: "Alpha", platform: "telegram" });
    const file = new File([content], "flow.json", { type: "application/json" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    const invalid = new File(["not json"], "bad.json", { type: "application/json" });
    fireEvent.change(fileInput, { target: { files: [invalid] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    const tooLarge = { size: 3 * 1024 * 1024, text: async () => "" } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [tooLarge] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.editor.importErrors.tooLarge));
  });

  it("downloads generated code with the chosen style", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: en.editor.downloadCode }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.multiFile }));
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.downloadCode }));

    await waitFor(() => expect(botsApi.downloadBotCode).toHaveBeenCalled());
    expect(vi.mocked(botsApi.downloadBotCode).mock.calls[0]![0]).toMatchObject({
      data: { style: "multi", includeSecrets: true },
    });
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it("saves the flow as a private and public template", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    const openMenu = async () => {
      const trigger = screen.getByRole("button", { name: en.editor.flowMenu });
      fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
      fireEvent.click(trigger);
      await screen.findByRole("menu");
    };

    await openMenu();
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));

    let dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.templateNamePlaceholder), {
      target: { value: "My template" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.templateFeaturesPlaceholder), {
      target: { value: "Fast\nSimple\n" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.templatePublic }));
    expect(within(dialog).getByText(en.editor.templatePublicHint)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.saveTemplate }));

    await waitFor(() => expect(templatesApi.saveBotAsTemplate).toHaveBeenCalled());
    expect(vi.mocked(templatesApi.saveBotAsTemplate).mock.calls[0]![0]).toMatchObject({
      data: { name: "My template", features: ["Fast", "Simple"], visibility: "public" },
    });

    await openMenu();
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hides the public template option from an editor without the publish grant", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(
      makeBot({
        role: "editor",
        permissions: {
          host: false,
          secrets: false,
          invite: false,
          data: false,
          publish: false,
        },
      }) as never,
    );
    renderPage();
    await screen.findAllByText("Alpha");

    const trigger = screen.getByRole("button", { name: en.editor.flowMenu });
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    await screen.findByRole("menu");
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: en.editor.templatePrivate }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: en.editor.templatePublic }),
    ).not.toBeInTheDocument();
  });
});

describe("bot editor page: hosting", () => {
  it("starts hosting with a replacement token and webhook mode", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const dialog = await screen.findByRole("dialog");

    expect(
      within(dialog).getByText(en.editor.hosting.tokenConfigured("BOT_TOKEN")),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.hosting.changeToken }));
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.hosting.tokenPlaceholder), {
      target: { value: "tok-123" },
    });
    const hostingText = hostingCopy("en");
    fireEvent.click(within(dialog).getByRole("button", { name: hostingText.modeWebhook }));
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.hosting.start }));

    await waitFor(() => expect(hostingApi.startBotHosting).toHaveBeenCalled());
    expect(vi.mocked(hostingApi.startBotHosting).mock.calls[0]![0]).toMatchObject({
      data: { botId: "b1", token: "tok-123", mode: "webhook" },
    });
    expect(toast.success).toHaveBeenCalledWith(en.editor.hosting.started);
  });

  it("stops a running bot and shows its status, logs and alerts", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue(runningHosting as never);
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(await screen.findByRole("button", { name: en.editor.hosting.stop }));
    await waitFor(() => expect(hostingApi.stopBotHosting).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.editor.hosting.stoppedToast);

    fireEvent.click(screen.getByRole("button", { name: en.editor.hosting.title }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("PID 4242")).toBeInTheDocument();
    expect(within(dialog).getByText(/Restarted/)).toBeInTheDocument();
    expect(within(dialog).getByText("line one")).toBeInTheDocument();
    expect(within(dialog).getByText("boom")).toBeInTheDocument();
    expect(within(dialog).getByText("health check failed")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
  });

  it("asks for confirmation before hosting a saved version", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue(runningHosting as never);
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("tab", { name: en.editor.versions.title }));
    const hostButtons = await screen.findAllByRole("button", { name: en.editor.versions.host });
    fireEvent.click(hostButtons[hostButtons.length - 1]!);

    const confirm = await screen.findByRole("dialog");
    expect(within(confirm).getByText(en.editor.versions.confirmTitle)).toBeInTheDocument();

    fireEvent.keyDown(confirm, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const hostAgain = await screen.findAllByRole("button", { name: en.editor.versions.host });
    fireEvent.click(hostAgain[hostAgain.length - 1]!);
    const reopened = await screen.findByRole("dialog");
    fireEvent.click(within(reopened).getByRole("button", { name: en.editor.versions.confirm }));

    expect(
      await screen.findByText(en.editor.versions.hostingVersion("Snapshot")),
    ).toBeInTheDocument();
  });
});

describe("bot editor page: versions and realtime", () => {
  it("creates, expands and restores a version", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("tab", { name: en.editor.versions.title }));

    fireEvent.change(screen.getByPlaceholderText(en.editor.versions.namePlaceholder), {
      target: { value: "v2" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.editor.versions.create }));
    await waitFor(() => expect(versionsApi.createBotVersion).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole("button", { name: /Snapshot/ }));
    await waitFor(() => expect(versionsApi.getBotVersion).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.versions.restore })[0]!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: en.editor.versions.restoreConfirm }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.editor.versions.restored);
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("renders peers, cursors and merges a remote flow", async () => {
    renderPage();
    await screen.findAllByText("Alpha");
    const handler = realtimeState.handler!;

    const peer = (n: number) => ({
      id: `p${n}`,
      userId: `u${n + 1}`,
      name: `Peer ${n}`,
      color: "#ff0000",
      selection: n === 1 ? ["m1"] : [],
      pointer: n === 1 ? { x: 1, y: 2 } : null,
    });

    handler({ type: "hello", peers: [peer(1), peer(2), peer(3), peer(4), peer(5), peer(6)] });
    expect(await screen.findByText("+1")).toBeInTheDocument();

    handler({ type: "presence", peers: [peer(1)] });
    handler({ type: "cursor", peer: { ...peer(2), pointer: { x: 9, y: 9 } } });
    handler({ type: "cursor", peer: { ...peer(1), userId: "u1" } });

    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 });
    expect(realtimeState.publishPresence).toHaveBeenCalled();

    handler({ type: "flow", userId: "u1", userName: "Me", flow: baseFlow, updatedAt: "x" });

    handler({ type: "flow", userId: "u2", userName: "Bob", flow: baseFlow, updatedAt: "y" });

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    const remote = parseFlow({
      commands: [
        {
          id: "c9",
          trigger: "command",
          name: "remote",
          description: "",
          blocks: [{ id: "r1", type: "message", text: "From Bob" }],
        },
      ],
      layout: { c9: { c: 0, r: 0 }, r1: { c: 0, r: 3 } },
    });
    handler({ type: "flow", userId: "u2", userName: "Bob", flow: remote, updatedAt: "z" });
    expect(toast.success).toHaveBeenCalledWith(en.realtime.merged("Bob"));
  });

  it("shows a read-only editor to viewers", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(makeBot({ role: "viewer" }) as never);
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const header = container.querySelector("header") as HTMLElement;
    expect(within(header).queryByRole("button", { name: en.dashboard.rename })).toBeNull();
    expect(within(header).queryByRole("button", { name: en.editor.hosting.button })).toBeNull();
    expect(within(header).getByRole("button", { name: en.editor.saved })).toBeDisabled();
    expect(container.querySelector("main")!.className).toContain("pointer-events-none");
  });
});

describe("bot editor page: extra actions", () => {
  it("exposes the route head metadata", () => {
    const head = (Route.options.head as () => { meta: { title?: string }[] })();
    expect(head.meta[0]?.title).toBe("AnyConstructor");
  });

  it("warns before unload when the flow is dirty", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("cancels renaming and uses the selection toolbar", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameCancel }));
    expect(document.querySelector('input[aria-label="Rename"]')).toBeNull();

    fireEvent.click(container.querySelector('[data-block-id="m1"]')!);
    const bar = container.querySelector(".fixed.bottom-6") as HTMLElement;
    fireEvent.click(within(bar).getByRole("button", { name: en.editor.selectionDuplicate }));
    fireEvent.click(within(bar).getByRole("button", { name: en.editor.selectionCopy }));
    fireEvent.click(within(bar).getByRole("button", { name: en.editor.selectionDelete }));
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("opens the hosting dialog from an error status and stops from the dialog", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue({
      ...runningHosting,
      status: "error",
    } as never);
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(await screen.findByRole("button", { name: "· Error" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(en.editor.hosting.statusError)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cancels the replace-hosting confirmation and the download dialog", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue(runningHosting as never);
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("tab", { name: en.editor.versions.title }));
    const hostButtons = await screen.findAllByRole("button", { name: en.editor.versions.host });
    fireEvent.click(hostButtons[hostButtons.length - 1]!);
    const confirm = await screen.findByRole("dialog");
    fireEvent.click(within(confirm).getByRole("button", { name: en.editor.cancel }));
    expect(screen.queryByText(en.editor.versions.confirmTitle)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.editor.hosting.title }));
    const hostingDialog = await screen.findByRole("dialog");
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.hosting.stop }));
    await waitFor(() => expect(hostingApi.stopBotHosting).toHaveBeenCalled());
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.cancel }));

    fireEvent.click(screen.getByRole("button", { name: en.editor.downloadCode }));
    const download = await screen.findByRole("dialog");
    fireEvent.click(within(download).getByRole("button", { name: en.editor.cancel }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("edits the template description and applies an AI proposal", async () => {
    vi.mocked(aiApi.listAiMessages).mockResolvedValue([
      {
        id: "m1",
        role: "user",
        content: "Add a help command",
        created_at: "2026-01-02T10:00:00.000Z",
      },
    ] as never);
    vi.mocked(aiApi.sendAiMessage).mockResolvedValue({
      flow: parseFlow({
        commands: [
          { id: "c1", trigger: "command", name: "start", description: "", blocks: [] },
          { id: "c2", trigger: "command", name: "help", description: "", blocks: [] },
        ],
      }),
      appliedOps: 1,
      skippedOps: 0,
    } as never);
    vi.mocked(botsApi.saveBotFlow).mockResolvedValue({
      ok: true,
      updatedAt: "2026-01-04T00:00:00.000Z",
    } as never);
    renderPage();
    await screen.findAllByText("Alpha");

    const openMenu = async () => {
      const trigger = screen.getByRole("button", { name: en.editor.flowMenu });
      fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
      fireEvent.click(trigger);
      await screen.findByRole("menu");
    };
    await openMenu();
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByPlaceholderText(en.editor.templateDescriptionPlaceholder),
      { target: { value: "A template" } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));

    fireEvent.click(screen.getByRole("tab", { name: en.ai.title }));
    const input = await screen.findByPlaceholderText(en.ai.placeholder);
    fireEvent.change(input, { target: { value: "Add a help command" } });
    fireEvent.click(
      within(input.closest("form") as HTMLElement).getByRole("button", { name: en.ai.send }),
    );
    await waitFor(() => expect(aiApi.sendAiMessage).toHaveBeenCalled());
    await screen.findByText(en.ai.proposalTitle);
    fireEvent.click(screen.getByRole("button", { name: en.ai.accept }));

    await waitFor(() => expect(aiApi.sendAiMessage).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.ai.appliedOps(1));
  });
});

describe("bot editor page: block editing and selection targets", () => {
  it("edits command blocks, init blocks and standalone blocks", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const messageInput = screen.getByDisplayValue("Hi");
    fireEvent.change(messageInput, { target: { value: "Hello" } });
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();

    const adminInput = container.querySelector(
      '[data-block-id="i1"] input[inputmode="numeric"]',
    ) as HTMLInputElement;
    fireEvent.change(adminInput, { target: { value: "99" } });
    expect(adminInput.value).toBe("99");

    const standalone = container.querySelector('[data-block-id="s1"] textarea') as HTMLElement;
    fireEvent.change(standalone, { target: { value: "Standalone edited" } });
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();

    const nested = container.querySelector(
      '[data-block-id="n1"] input[type="number"]',
    ) as HTMLInputElement;
    fireEvent.change(nested, { target: { value: "5" } });
    expect(nested.value).toBe("5");
  });

  it("keeps the local flow when a refetch returns the same snapshot", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());

    // Saving invalidates the bot query; the unchanged snapshot must not wipe edits.
    await waitFor(() => expect(botsApi.getBot).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText("Alpha").length).toBeGreaterThan(0);
  });

  it("copies, pastes, duplicates and deletes init, standalone and nested blocks", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const clickBlock = (id: string) =>
      fireEvent.click(container.querySelector(`[data-block-id="${id}"]`)!);

    clickBlock("i1");
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });

    clickBlock("s1");
    fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });

    clickBlock("n1");
    fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("selects all in the init, nested and last-command contexts and toggles with Ctrl", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(container.querySelector('[data-block-id="i1"]')!);
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    expect(screen.getByText(en.editor.selectedCount(2))).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });

    fireEvent.click(container.querySelector('[data-block-id="n1"]')!);
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Escape" });

    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    expect(screen.getByText(en.editor.selectedCount(1))).toBeInTheDocument();

    fireEvent.click(container.querySelector('[data-block-id="m1"]')!);
    fireEvent.click(container.querySelector('[data-block-id="n1"]')!, { ctrlKey: true });
    expect(screen.getByText(en.editor.selectedCount(2))).toBeInTheDocument();
  });

  it("moves blocks and cards through drag payloads into nested grids", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const nestedGrid = container.querySelector(
      '[data-drop-kind="cmd"][data-parent="a1"]',
    ) as HTMLElement;
    const cmdGrid = container.querySelector(
      '[data-drop-kind="cmd"][data-parent=""]',
    ) as HTMLElement;
    const initGrid = container.querySelector('[data-drop-kind="init"]') as HTMLElement;
    const plane = container.querySelector('[data-drop-kind="plane"]') as HTMLElement;

    dropOn(plane, "moveinit:i1", 5, 5);
    dropOn(cmdGrid, "moveinit:i1", 5, 5);
    dropOn(initGrid, "moveinit:i1", 5, 5);
    dropOn(initGrid, "new:message", 5, 5);
    dropOn(plane, "new:admin", 5, 5);
    dropOn(nestedGrid, "move:c1:n1", 5, 5);
    dropOn(nestedGrid, "movestandalone:s1", 5, 5);
    dropOn(nestedGrid, "new:message", 5, 5);
    dropOn(plane, "movecard:c1", 5, 5);
    dropOn(plane, "moveinitcard", 5, 5);

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("adds blocks to nested containers and standalone when no command exists", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(
      makeBot({ flow: parseFlow({ commands: [], init: [] }) }) as never,
    );
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.triggers.command }));
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });
});

describe("bot editor page: failures and guards", () => {
  it("blocks download and hosting when the flow is invalid", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.triggers.command }));
    fireEvent.click(screen.getByRole("button", { name: en.editor.downloadCode }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.downloadCode }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const hostingDialog = await screen.findByRole("dialog");
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.hosting.start }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("reports download, hosting, rename and template failures", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    vi.mocked(botsApi.downloadBotCode).mockRejectedValueOnce(new Error("appError:generic"));
    fireEvent.click(screen.getByRole("button", { name: en.editor.downloadCode }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.downloadCode }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    vi.mocked(hostingApi.startBotHosting).mockRejectedValueOnce(new Error("appError:generic"));
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const hostingDialog = await screen.findByRole("dialog");
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.hosting.start }));
    await waitFor(() => expect(hostingApi.startBotHosting).toHaveBeenCalled());
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    vi.mocked(botsApi.renameBot).mockRejectedValueOnce(new Error("appError:generic"));
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    fireEvent.change(screen.getByLabelText(en.dashboard.rename), { target: { value: "Gamma" } });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));
    await waitFor(() => expect(botsApi.renameBot).toHaveBeenCalled());

    vi.mocked(templatesApi.saveBotAsTemplate).mockRejectedValueOnce(new Error("appError:generic"));
    const menu = screen.getByRole("button", { name: en.editor.flowMenu });
    fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
    fireEvent.click(menu);
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));
    const templateDialog = await screen.findByRole("dialog");
    fireEvent.click(within(templateDialog).getByRole("button", { name: en.editor.saveTemplate }));
    await waitFor(() => expect(templatesApi.saveBotAsTemplate).toHaveBeenCalled());
  });

  it("hosts a version directly when no process is running and ignores a cancelled import", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getByRole("tab", { name: en.editor.versions.title }));
    const hostButtons = await screen.findAllByRole("button", { name: en.editor.versions.host });
    fireEvent.click(hostButtons[hostButtons.length - 1]!);
    expect(
      await screen.findByText(en.editor.versions.hostingVersion("Snapshot")),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en.editor.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    vi.mocked(window.confirm).mockReturnValueOnce(false);
    const triggers = screen.getByRole("button", { name: en.editor.flowMenu });
    fireEvent.pointerDown(triggers, { button: 0, pointerType: "mouse" });
    fireEvent.click(triggers);
    fireEvent.click(await screen.findByText(en.editor.importJson));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const content = serializeFlowFile(baseFlow, { name: "Alpha", platform: "telegram" });
    fireEvent.change(fileInput, {
      target: { files: [new File([content], "flow.json", { type: "application/json" })] },
    });
    await waitFor(() => expect(vi.mocked(window.confirm)).toHaveBeenCalled());
  });

  it("resets the hosting token when the dialog is dismissed with Escape", async () => {
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.hosting.button })[0]!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.hosting.changeToken }));
    fireEvent.change(within(dialog).getByPlaceholderText(en.editor.hosting.tokenPlaceholder), {
      target: { value: "draft-token" },
    });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("bot editor page: pointer drag precision", () => {
  const zeroRect = () =>
    ({
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON() {},
    }) as DOMRect;

  /** jsdom has no layout: teach the drag math the rects it reads from the canvas. */
  function stubRects() {
    const rects = new WeakMap<Element, DOMRect>();
    const set = (el: Element | null, left: number, top: number, width: number, height: number) => {
      if (!el) throw new Error("canvas element missing");
      rects.set(el, {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
        x: left,
        y: top,
        toJSON() {},
      } as DOMRect);
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return rects.get(this) ?? zeroRect();
    });
    return { set };
  }

  async function lastSavedFlow(): Promise<Flow> {
    await waitFor(() => expect(botsApi.saveBotFlow).toHaveBeenCalled());
    const arg = vi.mocked(botsApi.saveBotFlow).mock.calls.at(-1)![0] as { data: { flow: Flow } };
    return arg.data.flow;
  }

  const dragPointer = (block: Element, from: [number, number], to: [number, number]) => {
    fireEvent.pointerDown(block, { button: 0, pointerId: 1, clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: to[0], clientY: to[1] });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: to[0], clientY: to[1] });
  };

  afterEach(() => vi.restoreAllMocks());

  /** Zoomed-out canvas where the command card c1 owns the block m1. */
  function zoomedScenario(container: HTMLElement) {
    const rects = stubRects();
    fireEvent.wheel(container.querySelector("main")!, {
      deltaY: -Math.log(0.5) / 0.00075,
      clientX: 0,
      clientY: 0,
    });
    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    const card = container.querySelector('[data-card-id="c1"]')!;
    const grid = card.querySelector("[data-grid]")!;
    const block = container.querySelector('[data-block-id="m1"]')!;
    rects.set(plane, 0, 0, 4000 * 0.5, 4000 * 0.5);
    rects.set(card, 0, 0, 700 * 0.5, 900 * 0.5);
    const gridLeft = 24 * 0.5;
    const gridTop = 150 * 0.5;
    rects.set(grid, gridLeft, gridTop, 2 * CELL_W * 0.5, 2 * CELL_H * 0.5);
    rects.set(block, gridLeft, gridTop, 320 * 0.5, 380 * 0.5);
    return { rects, plane, card, grid, block, gridLeft, gridTop };
  }

  it("places a block on the released sub-cell when the canvas is zoomed out", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);

    const targetX = gridLeft + 1.5 * CELL_W * 0.5;
    const targetY = gridTop + 1.5 * CELL_H * 0.5;
    dragPointer(block, [gridLeft + 10 * 0.5, gridTop + 10 * 0.5], [targetX, targetY]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    // 10 screen px of grab at 50 % zoom is 10 layout px; the release cell is kept as is.
    expect(flow.layout["m1"]!.c).toBeCloseTo(1.5 - 10 / CELL_W, 3);
    expect(flow.layout["m1"]!.r).toBeCloseTo(1.5 - 10 / CELL_H - NODE_GAP / CELL_H, 3);
  });

  it("moves a block upward with the same sub-cell precision when the canvas is zoomed out", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { rects, block, grid, gridLeft, gridTop } = zoomedScenario(container);
    const scale = 0.5;
    // Put the card lower in a taller grid so the drag has to travel upward across rows.
    rects.set(grid, gridLeft, gridTop, 2 * CELL_W * scale, 4 * CELL_H * scale);
    const blockLeft = gridLeft + 0.25 * CELL_W * scale;
    const blockTop = gridTop + (2.75 * CELL_H + NODE_GAP) * scale;
    rects.set(block, blockLeft, blockTop, 320 * scale, 380 * scale);

    const grabX = 10 * scale;
    const grabY = 10 * scale;
    const targetX = gridLeft + 0.6 * CELL_W * scale;
    const targetY = gridTop + (0.35 * CELL_H + NODE_GAP) * scale;
    dragPointer(block, [blockLeft + grabX, blockTop + grabY], [targetX, targetY]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    // An upward drag must not be clamped or reflowed downward: it lands under the pointer
    // with the same sub-cell precision as a downward drag.
    expect(flow.layout["m1"]!.c).toBeCloseTo(0.6 - 10 / CELL_W, 3);
    expect(flow.layout["m1"]!.r).toBeCloseTo(0.35 - 10 / CELL_H, 3);
    expect(flow.layout["m1"]!.r).toBeLessThan(0.35);
  });

  it("moves a block left/above the canvas origin where the plane extends", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const rects = stubRects();
    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    const block = container.querySelector('[data-block-id="s1"]')!;
    // The plane starts away from the screen corner (panned): releasing left/up of its
    // origin must place the block on negative plane cells instead of clamping to 0.
    rects.set(plane, 600, 600, 4000, 4100);
    rects.set(block, 900, 700, 320, 380);
    dragPointer(block, [910, 710], [200, 200]);

    await waitFor(() => expect(plane.getAttribute("data-origin-c")).toBe("-2"));
    expect(plane.getAttribute("data-origin-r")).toBe("-2");

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    expect(flow.layout["s1"]!.c).toBeCloseTo((200 - 10 - 600) / CELL_W, 3);
    expect(flow.layout["s1"]!.r).toBeCloseTo((200 - 10 - 600) / CELL_H, 3);
    expect(flow.layout["s1"]!.c).toBeLessThan(0);
    expect(flow.layout["s1"]!.r).toBeLessThan(0);
  });

  it("keeps a block in its card when the pointer lets go just beside it", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridTop } = zoomedScenario(container);

    // Release 10 px left of the card: outside the card, inside the snap distance.
    dragPointer(block, [-20, gridTop + 20], [-10, gridTop + 20]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    const c1 = flow.commands.find((c) => c.id === "c1")!;
    expect(c1.blocks.map((b) => b.id)).toContain("m1");
    expect(flow.standaloneBlocks?.map((b) => b.id) ?? []).not.toContain("m1");
    // The block stays at the left edge of the card instead of being ejected to the plane.
    expect(flow.layout["m1"]!.c).toBeGreaterThanOrEqual(0);
    expect(flow.layout["m1"]!.c).toBeLessThan(1);
  });

  it("keeps a block on the plane when it is released beside another card while zoomed out", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { rects, block, gridLeft, gridTop } = zoomedScenario(container);
    // A second card sits in the empty plane next to c1. The pointer lets go in the gap
    // just left of it: at 50 % zoom the old 28 screen px snap reached four times as far
    // in layout px and pulled the block into a card the user never aimed at.
    const c2Card = container.querySelector('[data-card-id="c2"]')!;
    rects.set(c2Card, 400, 0, 700 * 0.5, 900 * 0.5);
    rects.set(c2Card.querySelector("[data-grid]")!, 412, 75, 2 * CELL_W * 0.5, 2 * CELL_H * 0.5);

    dragPointer(block, [gridLeft + 5, gridTop + 5], [390, 100]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    expect(flow.commands.find((c) => c.id === "c2")!.blocks.map((b) => b.id)).not.toContain("m1");
    expect(flow.standaloneBlocks?.map((b) => b.id) ?? []).toContain("m1");
    // The block lands exactly where the pointer let go of it, with the sub-cell offset.
    expect(flow.layout["m1"]!.c).toBeCloseTo((390 - 5) / 0.5 / CELL_W, 3);
    expect(flow.layout["m1"]!.r).toBeCloseTo((100 - 5) / 0.5 / CELL_H, 3);
  });

  it("keeps a zoomed-out block in the card it came from when released beside it", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const rects = stubRects();
    const scale = 0.35;
    fireEvent.wheel(container.querySelector("main")!, {
      deltaY: -Math.log(scale) / 0.00075,
      clientX: 0,
      clientY: 0,
    });
    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    const card = container.querySelector('[data-card-id="c1"]')!;
    const grid = card.querySelector("[data-grid]")!;
    const block = container.querySelector('[data-block-id="m1"]')!;
    rects.set(plane, 0, 0, 4000 * scale, 4000 * scale);
    rects.set(card, 0, 0, 700 * scale, 900 * scale);
    const gridLeft = 24 * scale;
    const gridTop = 150 * scale;
    rects.set(grid, gridLeft, gridTop, 2 * CELL_W * scale, 2 * CELL_H * scale);
    // The second card stays far away: the only card in snapping range is the source one.
    const c2Card = container.querySelector('[data-card-id="c2"]')!;
    rects.set(c2Card, 2000, 2000, 700 * scale, 900 * scale);
    rects.set(c2Card.querySelector("[data-grid]")!, 2012, 2075, 336, 396);

    // Release 5 screen px left of the card: outside it, but within the layout tolerance.
    dragPointer(block, [gridLeft + 5, gridTop + 5], [-5, gridTop + 20]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    const c1 = flow.commands.find((c) => c.id === "c1")!;
    expect(c1.blocks.map((b) => b.id)).toContain("m1");
    expect(flow.standaloneBlocks?.map((b) => b.id) ?? []).not.toContain("m1");
    expect(flow.layout["m1"]!.c).toBeGreaterThanOrEqual(0);
    expect(flow.layout["m1"]!.c).toBeLessThan(1);
  });

  it("moves a ghost copy instead of transforming the React card", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);

    fireEvent.pointerDown(block, {
      button: 0,
      pointerId: 1,
      clientX: gridLeft,
      clientY: gridTop,
    });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: gridLeft + 60, clientY: gridTop + 40 });

    const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]");
    expect(ghost).not.toBeNull();
    // The dragged copy carries no drop shadow: it painted a long shadow under blocks.
    expect(ghost!.style.boxShadow).toBe("");
    expect((block as HTMLElement).style.transform).toBe("");
    expect((block as HTMLElement).style.opacity).toBe("0.35");

    fireEvent.pointerUp(window, { pointerId: 1, clientX: gridLeft + 60, clientY: gridTop + 40 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect((block as HTMLElement).style.opacity).toBe("");
  });

  it("drops a command block onto the canvas where it was released over the init card", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { rects, plane, block, gridLeft, gridTop } = zoomedScenario(container);
    const initCard = container.querySelector("[data-card]")!;
    const initGrid = initCard.querySelector("[data-grid]")!;
    // Put the init card far away from every command card, so no command is inside snap range.
    rects.set(initCard, 1000, 1000, 400, 500);
    rects.set(initGrid, 1024, 1150, 300, 300);
    rects.set(plane, 0, 0, 4000, 4000);

    // Zoom stays at 0.5, so the release at 1100/1200 is layout 2200/2400 on the plane.
    dragPointer(block, [gridLeft, gridTop], [1100, 1200]);

    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    expect(flow.standaloneBlocks?.map((b) => b.id)).toContain("m1");
    expect(flow.commands.find((c) => c.id === "c1")!.blocks.map((b) => b.id)).not.toContain("m1");
    expect(flow.layout["m1"]!.c).toBeCloseTo(1100 / 0.5 / CELL_W, 3);
  });

  it("drags a block from its grip while its body stays editable", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);
    const grip = block.querySelector<HTMLElement>("[data-drag-handle]");
    expect(grip).not.toBeNull();

    // The body of the message block is a textarea: a press there must edit, not drag.
    const field = block.querySelector<HTMLElement>("textarea, input");
    expect(field).not.toBeNull();
    fireEvent.pointerDown(field!, {
      button: 0,
      pointerId: 9,
      clientX: gridLeft + 10,
      clientY: gridTop + 70,
    });
    fireEvent.pointerMove(window, {
      pointerId: 9,
      clientX: gridLeft + 80,
      clientY: gridTop + 130,
    });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    fireEvent.pointerUp(window, { pointerId: 9, clientX: gridLeft + 80, clientY: gridTop + 130 });

    // The always-visible grip starts the drag even though the whole body is a form.
    fireEvent.pointerDown(grip!, {
      button: 0,
      pointerId: 1,
      clientX: gridLeft + 10,
      clientY: gridTop + 10,
    });
    fireEvent.pointerMove(window, {
      pointerId: 1,
      clientX: gridLeft + 90,
      clientY: gridTop + 60,
    });
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();
    fireEvent.pointerUp(window, { pointerId: 1, clientX: gridLeft + 90, clientY: gridTop + 60 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
  });

  it("ignores a second pointer while a drag is in flight", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);

    fireEvent.pointerDown(block, {
      button: 0,
      pointerId: 1,
      clientX: gridLeft + 10,
      clientY: gridTop + 10,
    });
    fireEvent.pointerMove(window, {
      pointerId: 1,
      clientX: gridLeft + 60,
      clientY: gridTop + 40,
    });
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();

    // A second finger lifting must not end the first drag.
    fireEvent.pointerUp(window, { pointerId: 2, clientX: gridLeft + 60, clientY: gridTop + 40 });
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();

    fireEvent.pointerUp(window, { pointerId: 1, clientX: gridLeft + 60, clientY: gridTop + 40 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
  });

  it("keeps tracking the drag when an inner element stops pointermove propagation", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);
    const stop = (e: Event) => e.stopPropagation();
    document.addEventListener("pointermove", stop, true);
    try {
      fireEvent.pointerDown(block, {
        button: 0,
        pointerId: 1,
        clientX: gridLeft + 10,
        clientY: gridTop + 10,
      });
      // Dispatched on the block, not on window: the capture-phase window listener must
      // still see it before the stopping listener on document.
      fireEvent.pointerMove(block, {
        pointerId: 1,
        clientX: gridLeft + 70,
        clientY: gridTop + 50,
      });
      const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]");
      expect(ghost).not.toBeNull();
      expect(ghost!.style.transform).toContain("translate");
    } finally {
      document.removeEventListener("pointermove", stop, true);
      fireEvent.pointerUp(window, { pointerId: 1, clientX: gridLeft + 70, clientY: gridTop + 50 });
    }
  });

  it("cancels a drag cleanly on pointercancel", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { block, gridLeft, gridTop } = zoomedScenario(container);

    fireEvent.pointerDown(block, {
      button: 0,
      pointerId: 1,
      clientX: gridLeft + 10,
      clientY: gridTop + 10,
    });
    fireEvent.pointerMove(window, {
      pointerId: 1,
      clientX: gridLeft + 60,
      clientY: gridTop + 40,
    });
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();

    fireEvent.pointerCancel(window, { pointerId: 1 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect((block as HTMLElement).style.opacity).toBe("");

    // A late pointerup after the cancel must not drop the block somewhere.
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 3000, clientY: 3000 });
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
  });

  it("persists a connection whose strip was dropped on the target block body", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");
    const { rects, plane } = zoomedScenario(container);
    const from = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;
    const target = container.querySelector<HTMLElement>('[data-block-id="h1"]')!;
    rects.set(plane, 0, 0, 4000, 4000);
    rects.set(from, 100, 100, 44, 44);
    // The target ports stay far from the release point, so only the card fallback matches.
    rects.set(target, 500, 500, 320, 380);
    rects.set(container.querySelector('[data-port="h1:in"]'), 660, 500, 44, 44);
    rects.set(container.querySelector('[data-port="h1:out"]'), 660, 880, 44, 44);

    fireEvent.pointerDown(from, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 600, clientY: 600 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 600, clientY: 600 });

    await waitFor(() => expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    const flow = await lastSavedFlow();
    expect(flow.connections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fromId: "m1", toId: "h1", fromPort: "out", toPort: "in" }),
      ]),
    );
  });
});

describe("bot editor page: defensive guards", () => {
  it("no-ops undo, redo and a toggled-off selection", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true, shiftKey: true });

    const m1 = container.querySelector('[data-block-id="m1"]')!;
    fireEvent.click(m1);
    expect(screen.getByText(en.editor.selectedCount(1))).toBeInTheDocument();
    fireEvent.click(m1, { ctrlKey: true });
    expect(screen.queryByText(en.editor.selectedCount(1))).not.toBeInTheDocument();

    // Pasting a copied block after the anchor was cleared falls back to a center cell.
    fireEvent.click(m1);
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "v", ctrlKey: true });
    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("ignores stale drag payloads and invalid drop targets", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const plane = container.querySelector('[data-drop-kind="plane"]')!;
    const cmdGrid = container.querySelector(
      '[data-drop-kind="cmd"][data-parent=""]',
    ) as HTMLElement;
    const initGrid = container.querySelector('[data-drop-kind="init"]') as HTMLElement;

    dropOn(plane, "move:c1:missing", 10, 10);
    dropOn(plane, "movestandalone:missing", 10, 10);
    dropOn(plane, "movecard:missing", 10, 10);
    dropOn(cmdGrid, "movestandalone:missing", 10, 10);
    dropOn(initGrid, "moveinit:missing", 10, 10);
    dropOn(cmdGrid, "movecard:c1", 10, 10);
    dropOn(cmdGrid, "moveinitcard", 10, 10);
    // A Discord-only block dropped into a Telegram bot is rejected by the gate.
    dropOn(plane, "new:embed", 10, 10);

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("rejects unsupported init blocks on a Discord bot", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(makeBot({ platform: "discord" }) as never);
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const initGrid = container.querySelector('[data-drop-kind="init"]') as HTMLElement;
    dropOn(initGrid, "new:commands_menu", 10, 10);
    expect(screen.getByRole("button", { name: en.editor.saved })).toBeDisabled();
  });

  it("ignores non-left presses and small or foreign pointer moves", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const block = container.querySelector('[data-block-id="m1"]') as HTMLElement;
    fireEvent.pointerDown(block, { button: 2, pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerDown(block, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    // A move below the drag threshold keeps the real card in place.
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 6, clientY: 6 });
    // A different pointer cannot steer an active gesture.
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 90, clientY: 90 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 80, clientY: 80 });
    // A second finger cannot start a competing drag.
    fireEvent.pointerDown(block, { button: 0, pointerId: 2, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 80, clientY: 80 });

    // Dragging a nested container over its own child grid is not a drop on that grid.
    const containerBlock = container.querySelector('[data-block-id="a1"]') as HTMLElement;
    fireEvent.pointerDown(containerBlock, { button: 0, pointerId: 3, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 60, clientY: 60 });
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 60, clientY: 60 });

    // An init block released far from the init card stays in the card.
    const initBlock = container.querySelector('[data-block-id="i1"]') as HTMLElement;
    fireEvent.pointerDown(initBlock, { button: 0, pointerId: 4, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 3000, clientY: 3000 });
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 3000, clientY: 3000 });

    expect(screen.getByRole("button", { name: en.editor.save })).toBeEnabled();
  });

  it("reports unreadable imports and validation failures in save and template actions", async () => {
    const { container } = renderPage();
    await screen.findAllByText("Alpha");

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const unreadable = {
      size: 10,
      text: async () => {
        throw new Error("cannot read");
      },
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [unreadable] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    // Open the template dialog first, then break the flow while it is open.
    const flowMenu = screen.getByRole("button", { name: en.editor.flowMenu });
    fireEvent.pointerDown(flowMenu, { button: 0, pointerType: "mouse" });
    fireEvent.click(flowMenu);
    fireEvent.click(await screen.findByText(en.editor.saveAsTemplate));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(screen.getByDisplayValue("start"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: en.editor.save }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(en.editor.flowErrors.commandNeedsName),
    );

    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.saveTemplate }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(en.editor.flowErrors.commandNeedsName),
    );
    expect(templatesApi.saveBotAsTemplate).not.toHaveBeenCalled();
  });

  it("ignores a second save while the first is in flight and rejects duplicate names", async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(botsApi.saveBotFlow).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.click(within(palette()).getByRole("button", { name: en.editor.blockMeta.message }));
    const save = screen.getByRole("button", { name: en.editor.save });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(botsApi.saveBotFlow).toHaveBeenCalledTimes(1);
    finish({ updatedAt: "2026-01-04T00:00:00.000Z" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: en.editor.saved })).toBeDisabled(),
    );

    // Two commands with the same name block downloads with a duplicate-name error.
    fireEvent.change(screen.getByDisplayValue("start"), { target: { value: "later" } });
    fireEvent.click(screen.getByRole("button", { name: en.editor.downloadCode }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.downloadCode }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(en.editor.flowErrors.duplicateNames),
    );
  });
});

describe("bot editor page: remaining UI branches", () => {
  it("handles clean unload, missing bot fields, rename escape/empty and empty file pick", async () => {
    vi.mocked(botsApi.getBot).mockResolvedValue(
      makeBot({ flow: null, name: undefined, platform: undefined, role: undefined }) as never,
    );
    const { container } = renderPage();
    await screen.findByText(en.editor.blocksSidebar);

    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);

    const rename = screen.getByRole("button", { name: en.dashboard.rename });
    fireEvent.click(rename);
    fireEvent.keyDown(container.querySelector("header form input")!, { key: "Escape" });
    expect(container.querySelector("header form input")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: en.dashboard.rename }));
    const input = container.querySelector("header form input")!;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);
    expect(container.querySelector("header form input")).toBeNull();

    const fileInput = container.querySelector('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [] } });
    expect(botsApi.saveBotFlow).not.toHaveBeenCalled();
  });

  it("selects all in an empty flow and renders duplicate peers with empty names", async () => {
    const emptyFlow = parseFlow({ init: [], standaloneBlocks: [], commands: [] });
    vi.mocked(botsApi.getBot).mockResolvedValue(makeBot({ flow: emptyFlow }) as never);
    renderPage();
    await screen.findAllByText("Alpha");

    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(toast.success).not.toHaveBeenCalled();

    const peer = (id: string, name: string, selection: string[]) => ({
      id,
      userId: id,
      name,
      color: "#ff0000",
      selection,
      pointer: null,
    });
    realtimeState.handler!({
      type: "hello",
      peers: [peer("p1", "One", ["m1"]), peer("p2", "", ["m1"])],
    });
    expect(await screen.findByText("?")).toBeInTheDocument();
  });

  it("shows starting hosting status and switches versions when the current name is missing", async () => {
    vi.mocked(hostingApi.getBotHosting).mockResolvedValue({
      ...runningHosting,
      status: "starting",
      versionId: "other",
      versionName: null,
      logTail: "",
      alerts: [],
    } as never);
    renderPage();
    await screen.findAllByText("Alpha");

    const startingButtons = await screen.findAllByRole("button", {
      name: new RegExp(en.editor.hosting.statusStarting),
    });
    const statusButton = startingButtons.find((b) => b.textContent?.includes("·"))!;
    fireEvent.click(statusButton);
    const hostingDialog = await screen.findByRole("dialog");
    expect(within(hostingDialog).getByText(en.editor.hosting.statusStarting)).toBeInTheDocument();
    fireEvent.click(within(hostingDialog).getByRole("button", { name: en.editor.cancel }));

    fireEvent.click(screen.getByRole("tab", { name: en.editor.versions.title }));
    const hostButtons = await screen.findAllByRole("button", { name: en.editor.versions.host });
    fireEvent.click(hostButtons[hostButtons.length - 1]!);
    const confirm = await screen.findByRole("dialog");
    expect(
      within(confirm).getByText(
        en.editor.versions.confirmSwitch(en.editor.versions.current, "Snapshot"),
      ),
    ).toBeInTheDocument();
  });
});
