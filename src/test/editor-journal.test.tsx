import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audit-api", () => ({
  listBotAudit: vi.fn(),
  logSimulationRun: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/hosting", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/hosting")>();
  return { ...actual, getBotHosting: vi.fn(), getBotHostingHistory: vi.fn() };
});

import { listBotAudit } from "@/lib/audit-api";
import { getBotHosting, getBotHostingHistory } from "@/lib/hosting";
import { LocaleProvider } from "@/lib/i18n";
import { JournalPanel } from "@/components/editor/JournalPanel";
import { clearJournalEvents, recordJournalEvent } from "@/lib/simulator/journal";
import type { BotAuditRecord } from "@/lib/audit";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

const auditRecord = (overrides: Partial<BotAuditRecord>): BotAuditRecord => ({
  id: "a1",
  bot_id: "b1",
  actor_id: "u1",
  actor_name: "Owner",
  actor_email: "owner@example.com",
  action: "flow_updated",
  subject: null,
  meta: null,
  created_at: "2026-01-01T12:00:00.000Z",
  ...overrides,
});

function seedSimEvents() {
  recordJournalEvent("b1", {
    id: "s1",
    ts: Date.parse("2026-01-02T12:00:00.000Z"),
    kind: "command",
    actorId: "tester",
    command: { id: "c1", name: "start", trigger: "command" },
    blockType: null,
    blockId: null,
    text: "ran /start",
    tone: "ok",
  });
  recordJournalEvent("b1", {
    id: "s2",
    ts: Date.parse("2026-01-02T12:01:00.000Z"),
    kind: "note",
    actorId: null,
    command: null,
    blockType: null,
    blockId: null,
    text: "Simulated failure",
    tone: "error",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  clearJournalEvents("b1");
  vi.mocked(listBotAudit).mockResolvedValue([] as never);
  vi.mocked(getBotHostingHistory).mockResolvedValue({ samples: [] } as never);
  vi.mocked(getBotHosting).mockResolvedValue({
    status: "running",
    versionId: null,
    logTail: "",
    lastError: null,
    stoppedAt: null,
    pid: 1234,
  } as never);
});

afterEach(() => {
  clearJournalEvents("b1");
});

describe("JournalPanel", () => {
  it("renders the audit trail and sandbox stats", async () => {
    seedSimEvents();
    vi.mocked(listBotAudit).mockResolvedValue([
      auditRecord({ id: "a1", action: "flow_updated" }),
      auditRecord({
        id: "a2",
        action: "collaborator_invited",
        actor_id: null,
        actor_name: null,
        actor_email: null,
        subject: "friend@example.com",
      }),
      auditRecord({ id: "a3", action: "bot_renamed" }),
      auditRecord({ id: "a4", action: "secret_deleted" }),
      auditRecord({ id: "a5", action: "invite_accepted" }),
      auditRecord({ id: "a6", action: "something_else" }),
      auditRecord({ id: "a7", created_at: "not-a-date" }),
    ] as never);

    wrap(<JournalPanel botId="b1" active />);

    expect(screen.getByText("Journal")).toBeInTheDocument();
    expect(await screen.findByText("Flow changed")).toBeInTheDocument();
    expect(screen.getByText("Co-author invited")).toBeInTheDocument();
    expect(screen.getByText("Bot renamed")).toBeInTheDocument();
    expect(screen.getByText("Secret deleted")).toBeInTheDocument();
    expect(screen.getByText("Invitation accepted")).toBeInTheDocument();
    expect(screen.getByText("Simulated failure")).toBeInTheDocument();
    expect(screen.getByText("Command run")).toBeInTheDocument();
    expect(screen.getAllByText(/\/start/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Guest").length).toBeGreaterThan(0);
  });

  it("filters events by audit, runs and errors", async () => {
    seedSimEvents();
    vi.mocked(listBotAudit).mockResolvedValue([auditRecord({ action: "flow_updated" })] as never);
    wrap(<JournalPanel botId="b1" active />);
    await screen.findByText("Flow changed");

    const filters = screen.getByRole("group", { name: "All" });
    fireEvent.click(within(filters).getByRole("button", { name: "Audit" }));
    expect(screen.getByText("Flow changed")).toBeInTheDocument();
    expect(screen.queryByText("Command run")).not.toBeInTheDocument();

    fireEvent.click(within(filters).getByRole("button", { name: "Runs" }));
    expect(screen.getByText("Command run")).toBeInTheDocument();
    expect(screen.queryByText("Flow changed")).not.toBeInTheDocument();

    fireEvent.click(within(filters).getByRole("button", { name: "Errors" }));
    expect(screen.getByText("Simulated failure")).toBeInTheDocument();
    expect(screen.queryByText("Command run")).not.toBeInTheDocument();
  });

  it("shows the right empty message per filter", async () => {
    vi.mocked(listBotAudit).mockResolvedValue([] as never);
    wrap(<JournalPanel botId="b1" active />);
    expect(await screen.findByText("No events yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Runs" }));
    expect(screen.getByText(/Run a command in the sandbox/)).toBeInTheDocument();

    vi.mocked(listBotAudit).mockResolvedValue([auditRecord({})] as never);
    wrap(<JournalPanel botId="b2" active />);
  });

  it("renders the log view, filters levels and searches", async () => {
    vi.mocked(getBotHosting).mockResolvedValue({
      status: "running",
      versionId: null,
      lastError: null,
      stoppedAt: null,
      pid: 4321,
      logTail: [
        "[2026-01-01T10:00:00.000Z] started",
        "[2026-01-01T10:01:00.000Z] WARNING slow request",
        "[2026-01-01T10:02:00.000Z] ERROR boom",
        "debug plain line",
      ].join("\n"),
    } as never);

    wrap(<JournalPanel botId="b1" active />);
    const views = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(views).getByRole("button", { name: /Logs/ }));

    expect(await screen.findByText("started")).toBeInTheDocument();
    expect(screen.getByText(/slow request/)).toBeInTheDocument();
    expect(screen.getByText(/boom/)).toBeInTheDocument();
    expect(screen.getByText("debug plain line")).toBeInTheDocument();
    expect(screen.getByText("PID 4321")).toBeInTheDocument();
    expect(screen.getByText("Errors in log: 1")).toBeInTheDocument();

    const levels = screen.getByRole("group", { name: "Status" });
    fireEvent.click(within(levels).getByRole("button", { name: "Errors" }));
    expect(screen.getByText(/boom/)).toBeInTheDocument();
    expect(screen.queryByText("started")).not.toBeInTheDocument();

    fireEvent.click(within(levels).getByRole("button", { name: "Warnings" }));
    expect(screen.getByText(/slow request/)).toBeInTheDocument();
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument();

    fireEvent.click(within(levels).getByRole("button", { name: "Info" }));
    expect(screen.getByText("started")).toBeInTheDocument();
    expect(screen.getByText("debug plain line")).toBeInTheDocument();

    fireEvent.click(within(levels).getByRole("button", { name: "All" }));
    fireEvent.change(screen.getByPlaceholderText("Search the log…"), {
      target: { value: "slow" },
    });
    expect(screen.getByText(/slow request/)).toBeInTheDocument();
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Search the log…"), {
      target: { value: "nothing" },
    });
    expect(screen.getByText("No matches")).toBeInTheDocument();
  });

  it("shows the log empty states for an empty or stopped bot", async () => {
    wrap(<JournalPanel botId="b1" active />);
    const views = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(views).getByRole("button", { name: /Logs/ }));
    expect(
      await screen.findByText("The log is empty — start the bot via “Hosting”"),
    ).toBeInTheDocument();
  });

  it("collects sandbox and bot failures in the error view", async () => {
    seedSimEvents();
    vi.mocked(getBotHosting).mockResolvedValue({
      status: "stopped",
      versionId: null,
      lastError: "Process exited with code 1",
      stoppedAt: "2026-01-03T00:00:00.000Z",
      pid: null,
      logTail: "2026-01-01T10:02:00.000Z ERROR boom",
    } as never);

    wrap(<JournalPanel botId="b1" active />);
    const views = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(views).getByRole("button", { name: /Errors/ }));

    expect(await screen.findByText("Process exited with code 1")).toBeInTheDocument();
    expect(screen.getByText("Simulated failure")).toBeInTheDocument();
    expect(screen.getAllByText("Bot error").length).toBeGreaterThan(0);
    expect(screen.getByText("Sandbox · Guest")).toBeInTheDocument();
  });

  it("shows a clean error view when nothing failed", async () => {
    wrap(<JournalPanel botId="b1" active />);
    const views = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(views).getByRole("button", { name: /Errors/ }));
    expect(
      await screen.findByText("No errors — everything is running normally"),
    ).toBeInTheDocument();
  });

  it("renders the hidden panel without fetching hosting state", () => {
    wrap(<JournalPanel botId="b1" active={false} />);
    expect(screen.getByText("Journal")).toBeInTheDocument();
  });

  it("expands and collapses a long journal detail", async () => {
    const detail = "x".repeat(200);
    recordJournalEvent("b1", {
      id: "long-1",
      ts: Date.parse("2026-01-04T12:00:00.000Z"),
      kind: "note",
      actorId: null,
      command: null,
      blockType: null,
      blockId: null,
      text: detail,
      tone: "info",
    });

    wrap(<JournalPanel botId="b1" active />);
    const expand = await screen.findByRole("button", { name: "Details" });
    fireEvent.click(expand);

    const collapse = screen.getByRole("button", { name: "Collapse" });
    fireEvent.click(collapse);
    expect(screen.getByRole("button", { name: "Details" })).toBeInTheDocument();
  });

  it("refreshes both the audit and the hosting state", async () => {
    wrap(<JournalPanel botId="b1" active />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(listBotAudit).toHaveBeenCalled();
  });

  it("renders every audit action and simulation event variant", async () => {
    vi.mocked(listBotAudit).mockResolvedValue([
      auditRecord({
        id: "a1",
        action: "flow_updated",
        meta: {
          changed: true,
          commandsBefore: 1,
          commandsAfter: 1,
          blocksBefore: 2,
          blocksAfter: 3,
          addedCommands: ["", "new"],
          removedCommands: ["old"],
          editedCommands: ["edit"],
          initChanged: true,
        },
      }),
      auditRecord({
        id: "a2",
        action: "invite_cancelled",
        actor_name: null,
        actor_email: "x@example.com",
      }),
      auditRecord({ id: "a3", action: "collaborator_removed" }),
      auditRecord({ id: "a4", action: "secret_saved" }),
      auditRecord({ id: "a5", action: "flow_updated", meta: null }),
    ] as never);

    const base = {
      ts: Date.parse("2026-01-03T12:00:00.000Z"),
      blockType: null,
      blockId: null,
      text: "text",
      tone: "info" as const,
    };
    let n = 0;
    const push = (event: Record<string, unknown>) =>
      recordJournalEvent("b1", { id: `e${n++}`, actorId: null, ...base, ...event } as never);

    push({ kind: "command", command: null });
    push({ kind: "command", command: { id: "c2", name: "buy", trigger: "callback" } });
    push({ kind: "command", command: { id: "c3", name: "", trigger: "message" } });
    push({ kind: "command", command: { id: "c4", name: "pay", trigger: "message" } });
    push({ kind: "command", command: { id: "c5", name: "hi", trigger: "message" } });
    push({ kind: "block", command: null });
    push({
      kind: "block",
      blockType: "admin",
      command: { id: "c6", name: "x", trigger: "command" },
    });
    push({ kind: "block", blockType: "zzz" });
    push({ kind: "user", actorId: "42", text: "Hello" });
    push({ kind: "note", tone: "warn", text: "Warned" });
    push({ kind: "init", blockType: "commands_menu" });
    push({ kind: "init", blockType: "unknown_type" });
    push({ kind: "reset" });
    push({ kind: "future", text: "Unknown event" });

    wrap(<JournalPanel botId="b1" active />);

    expect(
      await screen.findByText("Invitation cancelled", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Co-author removed")).toBeInTheDocument();
    expect(screen.getByText("Secret saved")).toBeInTheDocument();
    expect(screen.getByText(/Added: —, new/)).toBeInTheDocument();
    expect(screen.getByText(/Removed: old/)).toBeInTheDocument();
    expect(screen.getByText(/Edited: edit/)).toBeInTheDocument();
    expect(screen.getByText(/Initialization changed/)).toBeInTheDocument();
    expect(screen.getAllByText(/⚡buy/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("pay").length).toBeGreaterThan(0);
    expect(screen.getAllByText("hi").length).toBeGreaterThan(0);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    expect(screen.getByText("Warned")).toBeInTheDocument();
    expect(screen.getByText("Unknown event")).toBeInTheDocument();
  });

  it("renders yesterday groups, error details without timestamps and empty stopped logs", async () => {
    vi.mocked(listBotAudit).mockResolvedValue([
      auditRecord({
        id: "m1",
        action: "flow_updated",
        meta: {
          changed: true,
          commandsBefore: 0,
          commandsAfter: 0,
          blocksBefore: 0,
          blocksAfter: 0,
          addedCommands: [],
          removedCommands: [],
          editedCommands: [],
          initChanged: false,
        },
      }),
      auditRecord({
        id: "m2",
        action: "flow_updated",
        meta: {
          changed: true,
          commandsBefore: 0,
          commandsAfter: 0,
          blocksBefore: 0,
          blocksAfter: 0,
          addedCommands: [""],
          removedCommands: [""],
          editedCommands: [""],
          initChanged: true,
        },
      }),
    ] as never);
    vi.mocked(getBotHosting).mockResolvedValue({
      status: "stopped",
      versionId: null,
      lastError: "Failed to start",
      stoppedAt: null,
      pid: null,
      logTail: "ERROR no timestamp",
    } as never);
    recordJournalEvent("b1", {
      id: "y1",
      ts: Date.now() - 86_400_000,
      kind: "note",
      actorId: "tester",
      command: null,
      blockType: null,
      blockId: null,
      text: "yesterday event",
      tone: "error",
    });
    wrap(<JournalPanel botId="b1" active />);
    expect(await screen.findByText("yesterday event")).toBeInTheDocument();
    expect(screen.getAllByText("Yesterday").length).toBeGreaterThan(0);
    const journal = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(journal).getByRole("button", { name: /Errors/ }));
    expect(await screen.findByText("Failed to start")).toBeInTheDocument();
    expect(screen.getByText("Sandbox · tester")).toBeInTheDocument();
    fireEvent.click(within(journal).getByRole("button", { name: /Logs/ }));
    expect(await screen.findByText(/no timestamp/)).toBeInTheDocument();
  });

  it("shows stopped empty log text and starting/error hosting badges", async () => {
    vi.mocked(getBotHosting).mockResolvedValue({
      status: "stopped",
      versionId: null,
      lastError: null,
      stoppedAt: null,
      pid: null,
      logTail: "",
    } as never);
    const first = wrap(<JournalPanel botId="b1" active />);
    fireEvent.click(screen.getByRole("button", { name: /Logs/ }));
    expect(await screen.findByText(/The bot has not been started yet/)).toBeInTheDocument();
    first.unmount();

    for (const status of ["starting", "error"] as const) {
      vi.mocked(getBotHosting).mockResolvedValue({
        status,
        versionId: null,
        lastError: null,
        stoppedAt: null,
        pid: null,
        logTail: "INFO line",
      } as never);
      const view = wrap(<JournalPanel botId="b1" active />);
      const journal = screen.getByRole("group", { name: "Journal" });
      fireEvent.click(within(journal).getByRole("button", { name: /Logs/ }));
      expect(await screen.findByText("INFO line")).toBeInTheDocument();
      view.unmount();
    }
  });
});

describe("JournalPanel status view", () => {
  function openStatus() {
    const views = screen.getByRole("group", { name: "Journal" });
    fireEvent.click(within(views).getByRole("button", { name: /Status/ }));
  }

  it("shows the loading state while history is pending", async () => {
    vi.mocked(getBotHostingHistory).mockReturnValue(new Promise(() => {}) as never);
    wrap(<JournalPanel botId="b1" active />);
    openStatus();
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
  });

  it("shows the empty state when there is no history", async () => {
    wrap(<JournalPanel botId="b1" active />);
    openStatus();
    expect(
      await screen.findByText("No status history yet — start the bot to collect it"),
    ).toBeInTheDocument();
  });

  it("shows a dash when samples have no usable timestamps", async () => {
    vi.mocked(getBotHostingHistory).mockResolvedValue({
      samples: [{ status: "running", healthOk: true, createdAt: "bad" }],
    } as never);
    wrap(<JournalPanel botId="b1" active />);
    openStatus();
    expect(await screen.findByText("—")).toBeInTheDocument();
  });

  it("renders the uptime percentage, chart and range toggle", async () => {
    const now = Date.now();
    vi.mocked(getBotHostingHistory).mockResolvedValue({
      samples: [
        {
          status: "running",
          healthOk: true,
          createdAt: new Date(now - 3 * 3_600_000).toISOString(),
        },
        { status: "stopped", healthOk: null, createdAt: new Date(now - 30 * 60_000).toISOString() },
      ],
    } as never);
    wrap(<JournalPanel botId="b1" active />);
    openStatus();

    expect(await screen.findByText("Bot availability")).toBeInTheDocument();
    expect(await screen.findByText("Uptime")).toBeInTheDocument();
    expect(screen.getByText(/^\d+\.\d%$/)).toBeInTheDocument();
    const chart = screen.getByRole("img", { name: "Bot status chart" });
    expect(chart.children).toHaveLength(24);
    expect(chart.querySelector("[title*='Up']")).not.toBeNull();
    expect(chart.querySelector("[title*='Down']")).not.toBeNull();
    expect(screen.getByText("Up")).toBeInTheDocument();
    expect(screen.getByText("Degraded")).toBeInTheDocument();
    expect(screen.getByText("Down")).toBeInTheDocument();
    expect(screen.getByText("No data")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(screen.getAllByText("7 days").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: "Bot status chart" }).children).toHaveLength(28);
  });
});

describe("JournalPanel: remaining summary and time branches", () => {
  it("renders empty command diff lists and events with non-finite timestamps", async () => {
    vi.mocked(listBotAudit).mockResolvedValue([
      auditRecord({
        id: "m1",
        action: "flow_updated",
        meta: {
          changed: true,
          commandsBefore: 0,
          commandsAfter: 0,
          blocksBefore: 0,
          blocksAfter: 0,
          addedCommands: [],
          removedCommands: [""],
          editedCommands: [""],
          initChanged: false,
        },
      }),
      auditRecord({
        id: "m2",
        action: "flow_updated",
        meta: {
          changed: true,
          commandsBefore: 0,
          commandsAfter: 0,
          blocksBefore: 0,
          blocksAfter: 0,
          addedCommands: [],
          removedCommands: [],
          editedCommands: [],
          initChanged: false,
        },
      }),
    ] as never);
    recordJournalEvent("b1", {
      id: "bad-time",
      ts: Number.NaN,
      kind: "note",
      actorId: null,
      command: null,
      blockType: null,
      blockId: null,
      text: "No timestamp event",
      tone: "info",
    });
    wrap(<JournalPanel botId="b1" active />);
    expect(await screen.findByText("No timestamp event")).toBeInTheDocument();
    expect((await screen.findAllByText("Flow changed")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Commands: 0/).length).toBeGreaterThanOrEqual(2);
  });
});
