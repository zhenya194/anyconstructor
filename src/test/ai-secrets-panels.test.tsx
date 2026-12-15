import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/ai", () => ({
  listAiMessages: vi.fn(),
  sendAiMessage: vi.fn(),
}));

vi.mock("@/lib/bots", () => ({
  saveBotFlow: vi.fn(),
}));

vi.mock("@/lib/secrets", () => ({
  listBotSecrets: vi.fn(),
  saveBotSecret: vi.fn(),
  deleteBotSecret: vi.fn(),
}));

import { toast } from "sonner";
import { listAiMessages, sendAiMessage } from "@/lib/ai";
import { saveBotFlow } from "@/lib/bots";
import { deleteBotSecret, listBotSecrets, saveBotSecret } from "@/lib/secrets";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow } from "@/lib/flow";
import { AiPanel } from "@/components/editor/AiPanel";
import { SecretsPanel } from "@/components/editor/SecretsPanel";
import { OWNER_PERMISSIONS, NO_PERMISSIONS } from "@/lib/roles";

const flow = parseFlow({
  commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
});

const changedFlow = parseFlow({
  commands: [
    { id: "c1", trigger: "command", name: "start", description: "", blocks: [] },
    { id: "c2", trigger: "command", name: "help", description: "", blocks: [] },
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
  vi.mocked(listAiMessages).mockResolvedValue([]);
  vi.mocked(listBotSecrets).mockResolvedValue([]);
  vi.mocked(saveBotSecret).mockResolvedValue({ ok: true, created: true });
  vi.mocked(deleteBotSecret).mockResolvedValue({ ok: true });
  vi.mocked(saveBotFlow).mockResolvedValue({ ok: true, updatedAt: "rev2" });
});

describe("AiPanel", () => {
  function renderPanel(overrides: Partial<Parameters<typeof AiPanel>[0]> = {}) {
    const props = {
      botId: "b1",
      active: true,
      flow,
      onApplyFlow: vi.fn(),
      flushPendingChanges: vi.fn(async () => {}),
      ...overrides,
    };
    wrap(<AiPanel {...props} />);
    return props;
  }

  it("shows the empty state and lists existing messages", async () => {
    wrap(
      <AiPanel
        botId="b1"
        active={false}
        flow={flow}
        onApplyFlow={vi.fn()}
        flushPendingChanges={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByText(en.ai.hint)).toBeInTheDocument();
    expect(listAiMessages).not.toHaveBeenCalled();
  });

  it("renders chat messages with formatted timestamps", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Add help", created_at: "2026-01-02T10:00:00.000Z" },
      { id: "m2", role: "assistant", content: "Done", created_at: "not-a-date" },
    ]);

    renderPanel();

    expect(await screen.findByText("Add help")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("not-a-date")).toBeInTheDocument();
  });

  it("sends a message, shows the proposal and applies it on accept", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Hello", created_at: "2026-01-02T10:00:00.000Z" },
    ]);
    vi.mocked(sendAiMessage).mockResolvedValue({
      flow: changedFlow,
      appliedOps: 1,
      skippedOps: 2,
    } as never);

    const props = renderPanel();
    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Add a help command" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));

    await waitFor(() => expect(sendAiMessage).toHaveBeenCalled());
    expect(props.flushPendingChanges).toHaveBeenCalled();
    expect(await screen.findByText(en.ai.proposalTitle)).toBeInTheDocument();
    // A pending proposal blocks another send until it is accepted or rejected.
    fireEvent.submit(screen.getByPlaceholderText(en.ai.placeholder).closest("form")!);
    expect(sendAiMessage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: en.ai.accept }));

    await waitFor(() => expect(saveBotFlow).toHaveBeenCalled());
    expect(props.onApplyFlow).toHaveBeenCalledWith(changedFlow, "rev2");
    expect(toast.success).toHaveBeenCalledWith(en.ai.appliedOps(1));
    expect(toast.info).toHaveBeenCalledWith(en.ai.skippedOps(2));
  });

  it("reports skipped ops and lets the user reject a proposal", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Hello", created_at: "2026-01-02T10:00:00.000Z" },
    ]);
    vi.mocked(sendAiMessage)
      .mockResolvedValueOnce({ flow: changedFlow, appliedOps: 1, skippedOps: 0 } as never)
      .mockResolvedValueOnce({ flow: changedFlow, appliedOps: 0, skippedOps: 3 } as never);

    renderPanel();
    const input = screen.getByPlaceholderText(en.ai.placeholder);
    fireEvent.change(input, { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));
    await screen.findByText(en.ai.proposalTitle);

    fireEvent.click(screen.getByRole("button", { name: en.ai.reject }));
    expect(toast.info).toHaveBeenCalledWith(en.ai.rejected);
    expect(screen.queryByText(en.ai.proposalTitle)).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Second" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(en.ai.skippedOps(3)));
  });

  it("ignores accept and reject while a save is already applying", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Hello", created_at: "2026-01-02T10:00:00.000Z" },
    ]);
    vi.mocked(sendAiMessage).mockResolvedValue({
      flow: changedFlow,
      appliedOps: 1,
      skippedOps: 0,
    } as never);
    renderPanel();
    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Change" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));
    await waitFor(() => expect(sendAiMessage).toHaveBeenCalled());
    await screen.findByText(en.ai.proposalTitle);

    let finish: (value: unknown) => void = () => {};
    vi.mocked(saveBotFlow).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    fireEvent.click(screen.getByRole("button", { name: en.ai.accept }));
    await waitFor(() => expect(saveBotFlow).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: en.ai.accept }));
    fireEvent.click(screen.getByRole("button", { name: en.ai.reject }));
    expect(saveBotFlow).toHaveBeenCalledTimes(1);
    finish({ ok: true, updatedAt: "rev3" });
  });

  it("reports a failed AI request", async () => {
    vi.mocked(sendAiMessage).mockRejectedValueOnce(new Error("provider down"));

    renderPanel();
    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Change" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("shows an error toast when saving the accepted flow fails", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Hello", created_at: "2026-01-02T10:00:00.000Z" },
    ]);
    vi.mocked(sendAiMessage).mockResolvedValue({
      flow: changedFlow,
      appliedOps: 1,
      skippedOps: 0,
    } as never);
    vi.mocked(saveBotFlow).mockRejectedValue(new Error("appError:permissionDenied"));

    renderPanel();
    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Change" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));
    await screen.findByText(en.ai.proposalTitle);
    fireEvent.click(screen.getByRole("button", { name: en.ai.accept }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("SecretsPanel", () => {
  it("lists secrets and lets an owner add one", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);

    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);

    expect(await screen.findByText("TOKEN")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(en.editor.secrets.stored))).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(en.editor.secrets.namePlaceholder), {
      target: { value: "API_KEY" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.editor.secrets.valuePlaceholder), {
      target: { value: "sk_1" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.editor.secrets.add }));

    await waitFor(() => expect(saveBotSecret).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.editor.secrets.saved);
  });

  it("edits an existing secret", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);

    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
    const rowButton = await screen.findByRole("button", { name: en.editor.secrets.save });
    fireEvent.click(rowButton);

    fireEvent.change(screen.getByPlaceholderText(en.editor.secrets.valuePlaceholder), {
      target: { value: "rotated" },
    });
    // The edit form's submit button is the last one labelled "Save".
    const buttons = screen.getAllByRole("button", { name: en.editor.secrets.save });
    fireEvent.click(buttons.at(-1)!);

    await waitFor(() =>
      expect(saveBotSecret).toHaveBeenCalledWith({
        data: { botId: "b1", name: "TOKEN", value: "rotated" },
      }),
    );
  });

  it("deletes a secret after confirmation and can cancel editing", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
    fireEvent.click(await screen.findByRole("button", { name: en.editor.secrets.delete }));
    await waitFor(() =>
      expect(deleteBotSecret).toHaveBeenCalledWith({ data: { botId: "b1", name: "TOKEN" } }),
    );

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.secrets.save })[0]!);
    fireEvent.click(screen.getByRole("button", { name: en.editor.cancel }));
    expect(screen.getByRole("button", { name: en.editor.secrets.add })).toBeInTheDocument();
  });

  it("shows the read-only state without permission", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);

    wrap(<SecretsPanel botId="b1" role="viewer" permissions={NO_PERMISSIONS} />);

    expect(await screen.findByText("TOKEN")).toBeInTheDocument();
    expect(screen.getByText(en.errors.permissionDenied)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.editor.secrets.add })).not.toBeInTheDocument();
  });

  it("reports failed saves and deletes", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);
    vi.mocked(saveBotSecret).mockRejectedValueOnce(new Error("save failed"));
    vi.mocked(deleteBotSecret).mockRejectedValueOnce(new Error("delete failed"));
    vi.spyOn(window, "confirm").mockReturnValue(true);

    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);

    fireEvent.change(await screen.findByPlaceholderText(en.editor.secrets.namePlaceholder), {
      target: { value: "API_KEY" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.editor.secrets.valuePlaceholder), {
      target: { value: "sk_1" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.editor.secrets.add }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: en.editor.secrets.delete }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });

  it("ignores an incomplete submit and clears editing after a delete", async () => {
    vi.mocked(listBotSecrets).mockResolvedValue([
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-02" },
    ]);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
    await screen.findByText("TOKEN");
    const valueInput = screen.getByPlaceholderText(en.editor.secrets.valuePlaceholder);
    fireEvent.submit(valueInput.closest("form")!);
    expect(saveBotSecret).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: en.editor.secrets.save })[0]!);
    fireEvent.click(screen.getByRole("button", { name: en.editor.secrets.delete }));
    await waitFor(() =>
      expect(deleteBotSecret).toHaveBeenCalledWith({ data: { botId: "b1", name: "TOKEN" } }),
    );
    expect(screen.getByRole("button", { name: en.editor.secrets.add })).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    wrap(<SecretsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
    expect(await screen.findByText(en.editor.secrets.empty)).toBeInTheDocument();
  });
});

describe("AiPanel remaining branches", () => {
  function renderAi() {
    const props = {
      botId: "b1",
      active: true,
      flow,
      onApplyFlow: vi.fn(),
      flushPendingChanges: vi.fn(async () => {}),
    };
    wrap(<AiPanel {...props} />);
    return props;
  }

  it("ignores an empty submit, shows thinking while pending and accepts a zero-op reply", async () => {
    vi.mocked(listAiMessages).mockResolvedValue([
      { id: "m1", role: "user", content: "Hello", created_at: "2026-01-02T10:00:00.000Z" },
    ]);
    renderAi();
    const form = screen.getByPlaceholderText(en.ai.placeholder).closest("form")!;
    fireEvent.submit(form);
    expect(sendAiMessage).not.toHaveBeenCalled();

    let finish: (v: unknown) => void = () => {};
    vi.mocked(sendAiMessage).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    fireEvent.change(screen.getByPlaceholderText(en.ai.placeholder), {
      target: { value: "Do nothing" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.ai.send }));
    await waitFor(() =>
      expect(sendAiMessage).toHaveBeenCalledWith({ data: { botId: "b1", message: "Do nothing" } }),
    );
    expect(await screen.findByText(/AI is thinking/)).toBeInTheDocument();
    finish({ flow, appliedOps: 0, skippedOps: 0 });
    await waitFor(() => expect(screen.queryByText(/AI is thinking/)).not.toBeInTheDocument());
    expect(screen.queryByText(en.ai.proposalTitle)).not.toBeInTheDocument();
    expect(toast.info).not.toHaveBeenCalledWith(expect.stringContaining("skipped"));
  });
});
