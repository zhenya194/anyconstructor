import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/bot-data", () => ({
  BOT_DB_PAGE_SIZE: 50,
  listBotDbTables: vi.fn(),
  getBotDbRows: vi.fn(),
  getBotDbUsers: vi.fn(),
  saveBotDbCell: vi.fn(),
  addBotDbRow: vi.fn(),
  deleteBotDbRow: vi.fn(),
  exportBotDbCsv: vi.fn(),
}));

vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn() }));

vi.mock("@/lib/bots", () => ({
  addCollaborator: vi.fn(),
  cancelInvite: vi.fn(),
  listCollaborators: vi.fn(),
  listPendingInvites: vi.fn(),
  removeCollaborator: vi.fn(),
  updateCollaborator: vi.fn(),
}));

import { getBotDbRows, getBotDbUsers, listBotDbTables } from "@/lib/bot-data";
import { listCollaborators, listPendingInvites } from "@/lib/bots";
import { LocaleProvider } from "@/lib/i18n";
import { OWNER_PERMISSIONS, NO_PERMISSIONS } from "@/lib/roles";
import { parseFlow } from "@/lib/flow";
import { BotDataPanel } from "@/components/editor/BotDataPanel";
import { CollaboratorsPanel } from "@/components/editor/CollaboratorsPanel";
import { EditorPalette } from "@/components/editor/EditorPalette";
import { SlidingTabs } from "@/components/SlidingTabs";

const columns = [
  { name: "id", type: "integer", primaryKey: true },
  { name: "name", type: "text", primaryKey: false },
];

const flow = parseFlow({
  init: [
    {
      id: "i1",
      type: "db_init",
      tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
    },
  ],
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listBotDbTables).mockResolvedValue({
    exists: true,
    tables: [{ name: "users", columns, rowCount: 1 }],
  } as never);
  vi.mocked(getBotDbRows).mockResolvedValue({
    exists: true,
    table: "users",
    columns,
    rows: [{ rowId: 1, values: { id: 1, name: "Ann" } }],
    total: 1,
    limit: 50,
    offset: 0,
  } as never);
  vi.mocked(getBotDbUsers).mockResolvedValue({ users: [] } as never);
  vi.mocked(listCollaborators).mockResolvedValue([
    {
      id: "u2",
      email: "friend@example.com",
      display_name: "Friend",
      created_at: "2026-01-01T00:00:00.000Z",
      role: "editor",
      permissions: NO_PERMISSIONS,
    },
  ] as never);
  vi.mocked(listPendingInvites).mockResolvedValue([] as never);
});

describe("editor sidebar typography", () => {
  it("uses readable text-sm sizing for the data panel controls and hints", async () => {
    wrap(<BotDataPanel botId="b1" flow={flow} role="owner" active onSchemaChange={() => true} />);
    expect(await screen.findByText("Ann")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New table" })).toHaveClass("text-sm");
    expect(screen.getByRole("button", { name: "Tables" })).toHaveClass("text-sm");
    expect(screen.getByRole("button", { name: "Users" })).toHaveClass("text-sm");
    expect(screen.getByText("1–1 of 1").parentElement).toHaveClass("text-sm");
  });

  it("uses readable text-sm sizing for the co-authors invite form and owner note", async () => {
    wrap(<CollaboratorsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
    expect(await screen.findByText("Friend")).toBeInTheDocument();

    const role = screen.getByRole("combobox", { name: "Role" });
    expect(role).toHaveClass("text-sm");
    expect(screen.getByRole("button", { name: "Editor" })).toHaveClass("text-sm");
    expect(screen.getByRole("button", { name: "Viewer" })).toHaveClass("text-sm");

    const hosting = screen.getByRole("checkbox", { name: "Hosting" });
    expect(hosting.closest("label")).toHaveClass("text-sm");

    const lifetime = screen.getByRole("combobox", { name: "Invite lifetime" });
    expect(lifetime).toHaveClass("text-sm");
    expect(lifetime.closest("label")).toHaveClass("text-sm");

    expect(screen.getByText("You own this bot")).toHaveClass("text-sm");
  });

  it("uses readable text-sm sizing for compact sliding tabs and editor palette hints", () => {
    wrap(
      <>
        <SlidingTabs
          size="sm"
          items={[{ id: "a", label: "Tab A" }]}
          value="a"
          onChange={() => {}}
        />
        <EditorPalette
          platform="telegram"
          addTrigger={() => {}}
          addInit={() => {}}
          addBlock={() => {}}
        />
      </>,
    );

    expect(screen.getByRole("button", { name: "Tab A" })).toHaveClass("text-sm");
    expect(screen.getByText("Blocks")).toHaveClass("text-sm");
    expect(screen.getByText("Drag a block into a command or click it.")).toHaveClass("text-sm");
  });
});
