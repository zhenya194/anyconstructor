import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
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

import {
  addBotDbRow,
  deleteBotDbRow,
  exportBotDbCsv,
  getBotDbRows,
  getBotDbUsers,
  listBotDbTables,
  saveBotDbCell,
} from "@/lib/bot-data";
import { downloadBlob } from "@/lib/download";
import { LocaleProvider } from "@/lib/i18n";
import { parseFlow } from "@/lib/flow";
import { BotDataPanel } from "@/components/editor/BotDataPanel";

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

const tables = {
  exists: true,
  tables: [{ name: "users", columns, rowCount: 1 }],
};

const page = {
  exists: true,
  table: "users",
  columns,
  rows: [{ rowId: 1, values: { id: 1, name: "Ann" } }],
  total: 1,
  limit: 50,
  offset: 0,
};

const users = {
  users: [{ table: "users", columns, rows: [{ rowId: 1, values: { id: 1, name: "Ann" } }] }],
};

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

function renderPanel(
  role: "owner" | "viewer" = "owner",
  onSchemaChange: ((change: unknown) => boolean) | undefined = () => true,
  panelFlow: ReturnType<typeof parseFlow> = flow,
) {
  return wrap(
    <BotDataPanel
      botId="b1"
      flow={panelFlow}
      role={role}
      active
      onSchemaChange={onSchemaChange as never}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listBotDbTables).mockResolvedValue(tables as never);
  vi.mocked(getBotDbRows).mockResolvedValue(page as never);
  vi.mocked(getBotDbUsers).mockResolvedValue(users as never);
  vi.mocked(saveBotDbCell).mockResolvedValue({ ok: true } as never);
  vi.mocked(addBotDbRow).mockResolvedValue({ ok: true } as never);
  vi.mocked(deleteBotDbRow).mockResolvedValue({ ok: true } as never);
  vi.mocked(exportBotDbCsv).mockResolvedValue({
    ok: true,
    filename: "users.csv",
    csv: "\uFEFFid,name\r\n1,Ann",
    rowCount: 1,
  } as never);
});

describe("BotDataPanel", () => {
  it("lists the tables and shows their rows", async () => {
    renderPanel();
    expect(await screen.findByText("Ann")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /users/ })).toBeInTheDocument();
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();
    expect(vi.mocked(listBotDbTables).mock.calls[0]![0]).toEqual({ data: { botId: "b1" } });
  });

  it("edits a cell inline and saves the new value", async () => {
    renderPanel();
    fireEvent.click(await screen.findByText("Ann"));
    const input = screen.getByLabelText("name") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Anna" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(vi.mocked(saveBotDbCell)).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", rowId: 1, column: "name", value: "Anna" },
      }),
    );
  });

  it("does not save an unchanged cell", async () => {
    renderPanel();
    fireEvent.click(await screen.findByText("Ann"));
    const input = screen.getByLabelText("name");
    fireEvent.blur(input);
    await waitFor(() => expect(screen.queryByLabelText("name")).not.toBeInTheDocument());
    expect(saveBotDbCell).not.toHaveBeenCalled();
  });

  it("deletes a row after confirmation", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Delete row" }));
    await waitFor(() =>
      expect(vi.mocked(deleteBotDbRow)).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", rowId: 1 },
      }),
    );
    confirm.mockRestore();
  });

  it("adds a row with the filled values", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Add row" }));
    fireEvent.change(screen.getByLabelText("new-name"), { target: { value: "Zed" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(vi.mocked(addBotDbRow)).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", values: { name: "Zed" } },
      }),
    );
  });

  it("downloads the whole table as CSV", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() =>
      expect(vi.mocked(exportBotDbCsv)).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users" },
      }),
    );
    await waitFor(() => expect(vi.mocked(downloadBlob)).toHaveBeenCalledOnce());
    const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(filename).toBe("users.csv");
    // Blob.text() drops the BOM, so check the bytes to prove Excel will see UTF-8.
    const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(await (blob as Blob).text()).toBe("id,name\r\n1,Ann");
    expect(toast.success).toHaveBeenCalledWith("Exported 1 row");
  });

  it("reports an empty export instead of downloading an empty file", async () => {
    vi.mocked(exportBotDbCsv).mockResolvedValue({
      ok: false,
      filename: "",
      csv: "",
      rowCount: 0,
    } as never);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Nothing to export: this table is empty or does not exist",
      ),
    );
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("shows the users view", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Users/ }));
    await waitFor(() => expect(getBotDbUsers).toHaveBeenCalled());
    expect(await screen.findByText("Ann")).toBeInTheDocument();
  });

  it("keeps viewers read-only", async () => {
    renderPanel("viewer");
    expect(await screen.findByText("Ann")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add row" })).not.toBeInTheDocument();
    expect(screen.getByText("Viewers cannot edit the data")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ann"));
    expect(screen.queryByLabelText("name")).not.toBeInTheDocument();
  });

  it("creates a table from the panel and sends it to the flow", async () => {
    const onSchemaChange = vi.fn(() => true);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "New table" }));
    fireEvent.change(screen.getByLabelText("Table name"), { target: { value: "scores" } });
    fireEvent.change(screen.getByLabelText("Column 1"), { target: { value: "points" } });
    fireEvent.change(screen.getByLabelText("Column 1 type"), { target: { value: "integer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(onSchemaChange).toHaveBeenCalledWith({
      kind: "create",
      table: { name: "scores", columns: [{ name: "points", type: "integer" }] },
    });
    expect(toast.success).toHaveBeenCalledWith("Table «scores» added");
  });

  it("shows a validation error instead of an unnamed table", async () => {
    const onSchemaChange = vi.fn(() => true);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "New table" }));
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(onSchemaChange).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Give the table a name and at least one named column");
  });

  it("explains that Cyrillic table and column names are not allowed", async () => {
    const onSchemaChange = vi.fn(() => true);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "New table" }));
    fireEvent.change(screen.getByLabelText("Table name"), { target: { value: "вееопоаое" } });
    fireEvent.change(screen.getByLabelText("Column 1"), { target: { value: "врапрв" } });
    fireEvent.click(screen.getByRole("button", { name: /Add column/ }));
    fireEvent.change(screen.getByLabelText("Column 2"), { target: { value: "оеап" } });
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(onSchemaChange).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      "Table and column names may contain only Latin letters, digits and «_»",
    );
  });

  it("edits the selected table schema", async () => {
    const onSchemaChange = vi.fn(() => true);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "Edit table" }));
    const name = screen.getByLabelText("Table name") as HTMLInputElement;
    expect(name.value).toBe("users");
    fireEvent.change(name, { target: { value: "members" } });
    fireEvent.click(screen.getByRole("button", { name: /Add column/ }));
    fireEvent.change(screen.getByLabelText("Column 2"), { target: { value: "score" } });
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(onSchemaChange).toHaveBeenCalledWith({
      kind: "replace",
      from: "users",
      table: {
        name: "members",
        columns: [
          { name: "name", type: "text" },
          { name: "score", type: "text" },
        ],
      },
    });
  });

  it("deletes a table after confirmation", async () => {
    const onSchemaChange = vi.fn(() => true);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "Delete table" }));
    expect(onSchemaChange).toHaveBeenCalledWith({ kind: "delete", name: "users" });
    expect(confirm).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("reports a refused schema change", async () => {
    renderPanel("owner", () => false);
    fireEvent.click(await screen.findByRole("button", { name: "New table" }));
    fireEvent.change(screen.getByLabelText("Table name"), { target: { value: "users" } });
    fireEvent.change(screen.getByLabelText("Column 1"), { target: { value: "name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(toast.error).toHaveBeenCalledWith("Could not change the table");
  });

  it("hides the table management from viewers", async () => {
    renderPanel("viewer");
    expect(await screen.findByText("Ann")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New table" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit table" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete table" })).not.toBeInTheDocument();
  });

  it("shows the declared tables when the bot database does not exist yet", async () => {
    vi.mocked(listBotDbTables).mockResolvedValue({ exists: false, tables: [] } as never);
    vi.mocked(getBotDbRows).mockResolvedValue({
      exists: false,
      table: "users",
      columns: [],
      rows: [],
      total: 0,
      limit: 50,
      offset: 0,
    } as never);
    renderPanel();
    expect(await screen.findByText("The bot database does not exist yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /users/ })).toBeInTheDocument();
    expect(screen.getByText("No rows in this table")).toBeInTheDocument();
  });

  it("lists declared id columns, server-only tables, null cells and empty users", async () => {
    vi.mocked(listBotDbTables).mockResolvedValue({
      exists: true,
      tables: [
        { name: "records", columns, rowCount: 1 },
        { name: "logs", columns, rowCount: 3 },
      ],
    } as never);
    vi.mocked(getBotDbRows).mockResolvedValue({
      exists: true,
      table: "records",
      columns: [],
      rows: [{ rowId: 1, values: { id: 1, title: null } }],
      total: 1,
      limit: 50,
      offset: 0,
    } as never);
    vi.mocked(getBotDbUsers).mockResolvedValue({
      users: [
        { table: "records", columns, rows: [] },
        { table: "logs", columns, rows: [{ rowId: 1, values: { id: 2, message: null } }] },
      ],
    } as never);
    const recordsFlow = parseFlow({
      init: [
        {
          id: "i1",
          type: "db_init",
          tables: [
            {
              name: "records",
              columns: [
                { name: "id", type: "integer" },
                { name: "title", type: "text" },
              ],
            },
          ],
        },
      ],
    });
    renderPanel("owner", () => true, recordsFlow);
    expect((await screen.findAllByText("1")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /logs/ })).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /logs/ }));
    await waitFor(() => expect(vi.mocked(getBotDbRows).mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByRole("button", { name: "Edit table" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Users/ }));
    expect((await screen.findAllByText("No rows in this table")).length).toBeGreaterThan(0);
  });

  it("handles empty users, empty tables and refuses schema edits without a callback", async () => {
    vi.mocked(getBotDbUsers).mockResolvedValue({ users: [] } as never);
    vi.mocked(listBotDbTables).mockResolvedValue({ exists: false, tables: [] } as never);
    const emptyFlow = parseFlow({});
    renderPanel("owner", null as never, emptyFlow);
    expect((await screen.findAllByText("No tables yet")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "New table" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Users/ }));
    expect(await screen.findByText("No user table found")).toBeInTheDocument();
  });

  it("reports failed saves, deletes and exports, and cancels confirmations", async () => {
    vi.mocked(saveBotDbCell).mockResolvedValue({ ok: false } as never);
    vi.mocked(deleteBotDbRow).mockResolvedValue({ ok: false } as never);
    vi.mocked(addBotDbRow).mockResolvedValue({ ok: false } as never);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPanel();
    fireEvent.click(await screen.findByText("Ann"));
    const input = screen.getByLabelText("name");
    fireEvent.change(input, { target: { value: "Anna" } });
    fireEvent.blur(input);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save the change"));
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    expect(deleteBotDbRow).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save the change"));
    fireEvent.click(screen.getByRole("button", { name: "Add row" }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(addBotDbRow).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", values: {} },
      }),
    );
    confirm.mockRestore();
  });

  it("cancels table creation, refuses delete table and handles confirmed change", async () => {
    vi.mocked(listBotDbTables).mockResolvedValue({
      exists: true,
      tables: [
        { name: "users", columns, rowCount: 1 },
        { name: "extra", columns, rowCount: 0 },
      ],
    } as never);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    let result = false;
    const onSchemaChange = vi.fn(() => result);
    renderPanel("owner", onSchemaChange);
    fireEvent.click(await screen.findByRole("button", { name: "New table" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Table name")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    expect(onSchemaChange).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    expect(toast.error).toHaveBeenCalledWith("Could not change the table");
    result = true;
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Table «users» deleted"));
    confirm.mockRestore();
  });
});

describe("BotDataPanel: remaining branches", () => {
  it("edits null cells with Escape and Enter, and changes a later column type", async () => {
    const onSchemaChange = vi.fn(() => true);
    vi.mocked(getBotDbRows).mockResolvedValue({
      ...page,
      rows: [{ rowId: 1, values: { id: 1, name: null } }],
    } as never);
    renderPanel("owner", onSchemaChange);
    const cell = await screen.findByRole("button", { name: "—" });
    fireEvent.click(cell);
    const input = screen.getByLabelText("name") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText("name")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "—" }));
    fireEvent.blur(screen.getByLabelText("name"));
    await waitFor(() => expect(screen.queryByLabelText("name")).not.toBeInTheDocument());
    expect(saveBotDbCell).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Edit table" }));
    fireEvent.click(screen.getByRole("button", { name: /Add column/ }));
    fireEvent.change(screen.getByLabelText("Column 2"), { target: { value: "score" } });
    fireEvent.change(screen.getByLabelText("Column 2 type"), { target: { value: "integer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save table" }));
    expect(onSchemaChange).toHaveBeenLastCalledWith({
      kind: "replace",
      from: "users",
      table: {
        name: "users",
        columns: [
          { name: "name", type: "text" },
          { name: "score", type: "integer" },
        ],
      },
    });
  });

  it("submits an inline edit with Enter", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Ann" }));
    const input = screen.getByLabelText("name");
    fireEvent.change(input, { target: { value: "Entered" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(saveBotDbCell).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", rowId: 1, column: "name", value: "Entered" },
      }),
    );
  });

  it("deletes the picked table and clears the selection", async () => {
    vi.mocked(listBotDbTables).mockResolvedValue({
      exists: true,
      tables: [
        { name: "users", columns, rowCount: 1 },
        { name: "extra", columns, rowCount: 0 },
      ],
    } as never);
    const onSchemaChange = vi.fn(() => true);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const twoTablesFlow = parseFlow({
      init: [
        {
          id: "i1",
          type: "db_init",
          tables: [
            { name: "users", columns: [{ name: "name", type: "text" }] },
            { name: "extra", columns: [{ name: "name", type: "text" }] },
          ],
        },
      ],
    });
    renderPanel("owner", onSchemaChange, twoTablesFlow);
    fireEvent.click(await screen.findByRole("button", { name: /extra/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    expect(onSchemaChange).toHaveBeenCalledWith({ kind: "delete", name: "extra" });
    expect(toast.success).toHaveBeenCalledWith("Table «extra» deleted");
    confirm.mockRestore();
  });

  it("handles a failed users query and a pending CSV export", async () => {
    vi.mocked(getBotDbUsers).mockRejectedValue(new Error("users failed"));
    let resolveExport: ((v: unknown) => void) | undefined;
    vi.mocked(exportBotDbCsv).mockReturnValue(
      new Promise((resolve) => {
        resolveExport = resolve;
      }) as never,
    );
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(exportBotDbCsv).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Download CSV" }).innerHTML).toContain(
      "animate-pulse",
    );
    resolveExport?.({ ok: false, filename: "", csv: "", rowCount: 0 });

    fireEvent.click(screen.getByRole("button", { name: /Users/ }));
    expect(await screen.findByText("No user table found")).toBeInTheDocument();
  });
});

describe("BotDataPanel: edit keys and pending rows", () => {
  it("keeps editing on other keys and omits blank values when adding a row", async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Ann" }));
    const input = screen.getByLabelText("name");
    fireEvent.keyDown(input, { key: "Tab" });
    expect(screen.getByLabelText("name")).toBeInTheDocument();
    fireEvent.blur(input);

    fireEvent.click(screen.getByRole("button", { name: "Add row" }));
    fireEvent.change(screen.getByLabelText("new-name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(addBotDbRow).toHaveBeenCalledWith({
        data: { botId: "b1", table: "users", values: {} },
      }),
    );
  });

  it("shows the loading state while table rows resolve", async () => {
    vi.mocked(listBotDbTables).mockResolvedValue(tables as never);
    vi.mocked(getBotDbRows).mockReturnValue(new Promise(() => {}) as never);
    renderPanel();
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
  });
});
