import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/versions", () => ({
  listBotVersions: vi.fn(),
  getBotVersion: vi.fn(),
  createBotVersion: vi.fn(),
}));

vi.mock("@/lib/bots", () => ({
  addCollaborator: vi.fn(),
  cancelInvite: vi.fn(),
  listCollaborators: vi.fn(),
  listPendingInvites: vi.fn(),
  removeCollaborator: vi.fn(),
  updateCollaborator: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  getBotAnalytics: vi.fn(),
}));

const chartSpy = vi.hoisted(() => ({
  barChart: [] as { data?: { date: string; count: number }[] }[],
  xAxis: [] as { tickFormatter?: (value: string) => string }[],
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  BarChart: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
    data?: { date: string; count: number }[];
  }) => {
    chartSpy.barChart.push(props);
    return <div>{children}</div>;
  },
  Bar: () => null,
  CartesianGrid: () => null,
  XAxis: (props: { tickFormatter?: (value: string) => string }) => {
    chartSpy.xAxis.push(props);
    return null;
  },
  YAxis: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

import { toast } from "sonner";
import { createBotVersion, getBotVersion, listBotVersions } from "@/lib/versions";
import {
  addCollaborator,
  cancelInvite,
  listCollaborators,
  listPendingInvites,
  removeCollaborator,
  updateCollaborator,
} from "@/lib/bots";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow, type Flow } from "@/lib/flow";
import { VersionsPanel } from "@/components/editor/VersionsPanel";
import { CollaboratorsPanel } from "@/components/editor/CollaboratorsPanel";
import { OWNER_PERMISSIONS, NO_PERMISSIONS } from "@/lib/roles";
import { getBotAnalytics } from "@/lib/analytics";
import { AnalyticsPanel } from "@/components/editor/AnalyticsPanel";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

const sampleFlow: Flow = parseFlow({
  init: [{ id: "i1", type: "admin", admins: [{ userId: "42", permissions: ["stats"] }] }],
  standaloneBlocks: [
    { id: "s1", type: "message", text: "Standalone text" },
    { id: "s2", type: "embed", title: "Embed title", description: "" },
  ],
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [
        { id: "b1", type: "set_variable", variable: "name", value: "x" },
        { id: "b2", type: "goto", command: "help" },
        { id: "b3", type: "delay", seconds: 3 },
        {
          id: "b4",
          type: "fsm_if",
          step: "waiting",
          blocks: [{ id: "b5", type: "db_init", tables: [{ name: "users", columns: [] }] }],
        },
      ],
    },
    {
      id: "c2",
      trigger: "message",
      name: "hello there",
      description: "",
      blocks: [],
    },
  ],
});

const versionRow = {
  id: "v1",
  name: "First version",
  created_at: "2026-01-01T00:00:00.000Z",
  author: "Owner",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listBotVersions).mockResolvedValue([versionRow] as never);
  vi.mocked(getBotVersion).mockResolvedValue({ ...versionRow, flow: sampleFlow } as never);
  vi.mocked(createBotVersion).mockResolvedValue(versionRow as never);
});

function renderVersions(overrides: Partial<Parameters<typeof VersionsPanel>[0]> = {}) {
  const onHostVersion = vi.fn();
  const onRestoreVersion = vi.fn();
  const utils = wrap(
    <VersionsPanel
      botId="b1"
      flow={sampleFlow}
      hosting={undefined}
      role="owner"
      permissions={OWNER_PERMISSIONS}
      onHostVersion={onHostVersion}
      onRestoreVersion={onRestoreVersion}
      {...overrides}
    />,
  );
  return { ...utils, onHostVersion, onRestoreVersion };
}

describe("VersionsPanel", () => {
  it("renders saved versions and the live editor state", async () => {
    renderVersions();
    expect(screen.getByText("Versions")).toBeInTheDocument();
    expect(await screen.findByText("First version")).toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();
  });

  it("shows the empty state when no snapshots exist", async () => {
    vi.mocked(listBotVersions).mockResolvedValue([] as never);
    renderVersions();
    expect(await screen.findByText("No saved versions yet")).toBeInTheDocument();
  });

  it("shows a load error when the list query fails", async () => {
    vi.mocked(listBotVersions).mockRejectedValue(new Error("appError:unauthorized") as never);
    renderVersions();
    expect(await screen.findByText("Could not load the version's blocks")).toBeInTheDocument();
  });

  it("creates a version with a trimmed name", async () => {
    renderVersions();
    const input = screen.getByPlaceholderText("Version name");
    fireEvent.change(input, { target: { value: "  Release  " } });
    fireEvent.click(screen.getByRole("button", { name: /Create version/ }));

    await waitFor(() => expect(createBotVersion).toHaveBeenCalled());
    expect(vi.mocked(createBotVersion).mock.calls[0]![0]).toMatchObject({
      data: { botId: "b1", name: "Release" },
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("reports a failed version creation", async () => {
    vi.mocked(createBotVersion).mockRejectedValue(new Error("appError:unauthorized") as never);
    renderVersions();
    fireEvent.change(screen.getByPlaceholderText("Version name"), { target: { value: "v2" } });
    fireEvent.click(screen.getByRole("button", { name: /Create version/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("expands the current flow and lists every block kind", () => {
    renderVersions();
    fireEvent.click(screen.getByText("Current"));
    expect(screen.getByText("Initialization")).toBeInTheDocument();
    expect(screen.getByText("Standalone blocks")).toBeInTheDocument();
    expect(screen.getByText(/Standalone text/)).toBeInTheDocument();
    expect(screen.getByText(/Embed title/)).toBeInTheDocument();
    expect(screen.getByText(/name/)).toBeInTheDocument();
    expect(screen.getByText(/help/)).toBeInTheDocument();
    expect(screen.getByText(/3s/)).toBeInTheDocument();
    expect(screen.getByText(/waiting/)).toBeInTheDocument();
    expect(screen.getByText("No blocks")).toBeInTheDocument();
    expect(screen.getByText(/hello there/)).toBeInTheDocument();
  });

  it("loads a snapshot's blocks when expanded and toggles closed again", async () => {
    renderVersions();
    const card = (await screen.findByText("First version")).closest("button")!;
    fireEvent.click(card);
    await waitFor(() =>
      expect(getBotVersion).toHaveBeenCalledWith({ data: { botId: "b1", versionId: "v1" } }),
    );
    expect(await screen.findByText(/Standalone text/)).toBeInTheDocument();

    fireEvent.click(card);
    expect(screen.queryByText(/Standalone text/)).not.toBeInTheDocument();
  });

  it("summarizes a quiz block by its question in the preview", async () => {
    vi.mocked(getBotVersion).mockResolvedValue({
      ...versionRow,
      flow: {
        ...sampleFlow,
        commands: [
          {
            id: "q1",
            trigger: "command",
            name: "quiz",
            description: "",
            blocks: [
              {
                id: "z1",
                type: "quiz",
                question: "What is love?",
                options: ["a", "b"],
                correct: 0,
              },
            ],
          },
        ],
      },
    } as never);
    renderVersions();
    fireEvent.click((await screen.findByText("First version")).closest("button")!);
    expect(await screen.findByText(/What is love\?/)).toBeInTheDocument();
  });

  it("reports a snapshot that cannot be loaded", async () => {
    vi.mocked(getBotVersion).mockResolvedValue(null as never);
    renderVersions();
    const card = (await screen.findByText("First version")).closest("button")!;
    fireEvent.click(card);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("hosts the current state and a saved version", async () => {
    const { onHostVersion } = renderVersions();
    fireEvent.click(
      screen
        .getByText("Current")
        .closest("button")!
        .parentElement!.querySelector("button:last-child")!,
    );
    expect(onHostVersion).toHaveBeenCalledWith({ versionId: null, name: "Current" });

    fireEvent.click(
      (await screen.findByText("First version"))
        .closest(".rounded-xl")!
        .querySelector("button:last-child")!,
    );
    expect(onHostVersion).toHaveBeenCalledWith({ versionId: "v1", name: "First version" });
  });

  it("asks for confirmation before restoring a snapshot", async () => {
    const { onRestoreVersion } = renderVersions();
    const restore = await screen.findByRole("button", { name: "Restore" });
    fireEvent.click(restore);

    expect(await screen.findByText("Restore this version?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Restore$/ }));
    expect(onRestoreVersion).toHaveBeenCalledWith(
      expect.objectContaining({ commands: expect.any(Array) }),
    );
    expect(toast.success).toHaveBeenCalled();
  });

  it("closes the restore dialog with Cancel and Escape", async () => {
    renderVersions();

    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Restore this version?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByText("Restore this version?")).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByText("Restore this version?")).not.toBeInTheDocument(),
    );
  });

  it("disables create, restore and host for a viewer", async () => {
    renderVersions({ role: "viewer", permissions: NO_PERMISSIONS });
    expect(screen.getByPlaceholderText("Version name")).toBeDisabled();
    const restore = await screen.findByRole("button", { name: "Restore" });
    expect(restore).toBeDisabled();
    const host = await screen.findAllByRole("button", { name: /Host/ });
    expect(host.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
  });

  it("marks the hosted version", async () => {
    renderVersions({
      hosting: { status: "running", versionId: "v1" } as never,
    });
    expect(await screen.findByText("Hosted")).toBeInTheDocument();
  });
});

describe("CollaboratorsPanel", () => {
  const collaborator = {
    id: "u2",
    email: "friend@example.com",
    display_name: "Friend",
    created_at: "2026-01-01T00:00:00.000Z",
    role: "editor" as const,
    permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
  };

  const invite = {
    id: "i1",
    email: "pending@example.com",
    display_name: null,
    created_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2026-02-01T00:00:00.000Z",
    role: "viewer" as const,
    permissions: NO_PERMISSIONS,
  };

  beforeEach(() => {
    vi.mocked(listCollaborators).mockResolvedValue([collaborator] as never);
    vi.mocked(listPendingInvites).mockResolvedValue([invite] as never);
    vi.mocked(addCollaborator).mockResolvedValue({ ok: true } as never);
    vi.mocked(updateCollaborator).mockResolvedValue({ ok: true } as never);
  });

  function renderCollaborators(overrides: Partial<Parameters<typeof CollaboratorsPanel>[0]> = {}) {
    return wrap(
      <CollaboratorsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} {...overrides} />,
    );
  }

  it("lists co-authors and pending invites", async () => {
    renderCollaborators();
    expect(await screen.findByText("Friend")).toBeInTheDocument();
    expect(screen.getByText("friend@example.com")).toBeInTheDocument();
    expect(screen.getByText("pending@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Expires/)).toBeInTheDocument();
  });

  it("shows the empty state when there is nobody to show", async () => {
    vi.mocked(listCollaborators).mockResolvedValue([] as never);
    vi.mocked(listPendingInvites).mockResolvedValue([] as never);
    renderCollaborators();
    expect(await screen.findByText("—")).toBeInTheDocument();
  });

  it("changes a collaborator role while keeping their grants", async () => {
    renderCollaborators();
    const select = (await screen.findByRole("combobox", { name: "Role" })) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "viewer" } });
    await waitFor(() => expect(updateCollaborator).toHaveBeenCalled());
    expect(vi.mocked(updateCollaborator).mock.calls[0]![0]).toMatchObject({
      data: {
        botId: "b1",
        userId: "u2",
        role: "viewer",
        permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
      },
    });
  });

  it("ignores selecting the role the collaborator already has", async () => {
    renderCollaborators();
    const select = (await screen.findByRole("combobox", { name: "Role" })) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "editor" } });
    expect(updateCollaborator).not.toHaveBeenCalled();
  });

  it("sends an invitation with role, permissions and lifetime", async () => {
    renderCollaborators();
    fireEvent.change(screen.getByPlaceholderText("collaborator email"), {
      target: { value: " New@Example.com " },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invite/ }));
    await waitFor(() => expect(addCollaborator).toHaveBeenCalled());
    expect(vi.mocked(addCollaborator).mock.calls[0]![0]).toMatchObject({
      data: {
        botId: "b1",
        email: "new@example.com",
        role: "editor",
        ttlDays: 7,
      },
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("ignores a second invite while the first one is in flight", async () => {
    vi.mocked(addCollaborator).mockReturnValue(new Promise(() => {}) as never);
    renderCollaborators();
    const email = screen.getByPlaceholderText("collaborator email");
    fireEvent.change(email, { target: { value: "new@example.com" } });
    const form = email.closest("form")!;
    fireEvent.submit(form);
    await waitFor(() => expect(addCollaborator).toHaveBeenCalledTimes(1));
    fireEvent.submit(form);
    expect(addCollaborator).toHaveBeenCalledTimes(1);
  });

  it("hides invite permissions from viewers but restores the draft for editors", async () => {
    renderCollaborators();
    const checkbox = screen.getByRole("checkbox", { name: /Hosting/ });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: /Viewer/ }));
    expect(screen.getAllByRole("checkbox")[0]).not.toBeChecked();
    expect(screen.getAllByRole("checkbox")[0]).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Editor/ }));
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
  });

  it("offers the data and publish grants in the invite form", async () => {
    renderCollaborators();
    const dataGrant = screen.getByRole("checkbox", { name: /Bot data/ });
    expect(screen.getByRole("checkbox", { name: /Publish templates/ })).toBeInTheDocument();
    fireEvent.click(dataGrant);
    expect(dataGrant).toBeChecked();
    fireEvent.change(screen.getByPlaceholderText("collaborator email"), {
      target: { value: "reader@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invite/ }));
    await waitFor(() => expect(addCollaborator).toHaveBeenCalled());
    expect(vi.mocked(addCollaborator).mock.calls[0]![0]).toMatchObject({
      data: { permissions: { data: true, publish: false } },
    });
  });

  it("invites a viewer without permissions even if the editor draft had some", async () => {
    renderCollaborators();
    fireEvent.click(screen.getByRole("checkbox", { name: /Invites/ }));
    fireEvent.click(screen.getByRole("button", { name: /Viewer/ }));
    fireEvent.change(screen.getByPlaceholderText("collaborator email"), {
      target: { value: "viewer@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invite/ }));
    await waitFor(() => expect(addCollaborator).toHaveBeenCalled());
    expect(vi.mocked(addCollaborator).mock.calls[0]![0]).toMatchObject({
      data: {
        role: "viewer",
        permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
      },
    });
  });

  it("reports a failed invitation", async () => {
    vi.mocked(addCollaborator).mockRejectedValue(
      new Error("appError:alreadyCollaborator") as never,
    );
    renderCollaborators();
    fireEvent.change(screen.getByPlaceholderText("collaborator email"), {
      target: { value: "friend@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Invite/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("hides management controls from an editor without the invite grant", async () => {
    renderCollaborators({ role: "editor", permissions: NO_PERMISSIONS });
    expect(await screen.findByText("Friend")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Role" })).not.toBeInTheDocument();
    expect(screen.getByText("You are a co-author — you can edit the bot")).toBeInTheDocument();
  });

  it("explains read-only access to a viewer", async () => {
    renderCollaborators({ role: "viewer", permissions: NO_PERMISSIONS });
    expect(await screen.findByText("You are a viewer — read-only access")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("collaborator email")).not.toBeInTheDocument();
  });
});

describe("CollaboratorsPanel management actions", () => {
  const editor = {
    id: "u2",
    email: "friend@example.com",
    display_name: "Friend",
    created_at: "2026-01-01T00:00:00.000Z",
    role: "editor" as const,
    permissions: { host: true, secrets: false, invite: false, data: false, publish: false },
  };
  const viewer = {
    ...editor,
    id: "u3",
    email: "viewer@example.com",
    display_name: null,
    role: "viewer" as const,
    permissions: NO_PERMISSIONS,
  };
  const pendingInvite = {
    id: "i1",
    email: "pending@example.com",
    display_name: null,
    created_at: "2026-01-01T00:00:00.000Z",
    expires_at: "not-a-date",
    role: "editor" as const,
    permissions: NO_PERMISSIONS,
  };

  function renderCollaborators() {
    return wrap(<CollaboratorsPanel botId="b1" role="owner" permissions={OWNER_PERMISSIONS} />);
  }

  beforeEach(() => {
    vi.mocked(listCollaborators).mockResolvedValue([editor, viewer] as never);
    vi.mocked(listPendingInvites).mockResolvedValue([pendingInvite] as never);
    vi.mocked(updateCollaborator).mockResolvedValue({ ok: true } as never);
    vi.mocked(removeCollaborator).mockResolvedValue({ ok: true } as never);
    vi.mocked(cancelInvite).mockResolvedValue({ ok: true } as never);
    vi.restoreAllMocks();
  });

  it("autosaves each permission toggle and keeps the dialog open", async () => {
    renderCollaborators();
    await screen.findByText("Friend");

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change permissions" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getAllByRole("checkbox")[1]!);
    await waitFor(() => expect(updateCollaborator).toHaveBeenCalled());
    expect(vi.mocked(updateCollaborator).mock.calls[0]![0]).toMatchObject({
      data: {
        botId: "b1",
        userId: "u2",
        role: "editor",
        permissions: { host: true, secrets: true, invite: false, data: false, publish: false },
      },
    });
    expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalled();
  });

  it("changes the invite lifetime and closes the permissions dialog", async () => {
    renderCollaborators();
    await screen.findByText("Friend");

    const lifetime = screen.getByRole("combobox", { name: "Invite lifetime" });
    fireEvent.change(lifetime, { target: { value: "30" } });
    expect(lifetime).toHaveValue("30");

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change permissions" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change permissions" }));
    const reopened = await screen.findByRole("dialog");
    fireEvent.click(within(reopened).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("reverts the toggle when the permission autosave fails", async () => {
    vi.mocked(updateCollaborator).mockRejectedValue(new Error("appError:forbidden") as never);
    renderCollaborators();
    await screen.findByText("Friend");

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change permissions" }));
    const dialog = await screen.findByRole("dialog");
    const secrets = within(dialog).getAllByRole("checkbox")[1]!;
    expect(secrets).not.toBeChecked();
    fireEvent.click(secrets);
    await waitFor(() => expect(secrets).not.toBeChecked());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("explains that a viewer cannot be granted permissions", async () => {
    renderCollaborators();
    await screen.findByText("Friend");

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[1]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change permissions" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Viewers have no extra permissions")).toBeInTheDocument();
    expect(within(dialog).queryAllByRole("checkbox")).toHaveLength(0);
    expect(updateCollaborator).not.toHaveBeenCalled();
  });

  it("removes collaborators only after confirmation", async () => {
    renderCollaborators();
    await screen.findByText("Friend");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(removeCollaborator).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await waitFor(() => expect(removeCollaborator).toHaveBeenCalled());
  });

  it("cancels invites only after confirmation and ignores blank emails", async () => {
    renderCollaborators();
    await screen.findByText("pending@example.com");
    expect(screen.getByText(/not-a-date/)).toBeInTheDocument();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

    fireEvent.click(screen.getByRole("button", { name: "Cancel invite" }));
    expect(cancelInvite).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel invite" }));
    await waitFor(() => expect(cancelInvite).toHaveBeenCalled());

    fireEvent.submit(screen.getByPlaceholderText("collaborator email").closest("form")!);
    expect(addCollaborator).not.toHaveBeenCalled();
  });

  it("reports update, remove and cancel failures", async () => {
    vi.mocked(updateCollaborator).mockRejectedValue(new Error("appError:forbidden") as never);
    vi.mocked(removeCollaborator).mockRejectedValue(new Error("appError:forbidden") as never);
    vi.mocked(cancelInvite).mockRejectedValue(new Error("appError:forbidden") as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderCollaborators();
    await screen.findByText("Friend");

    const select = screen.getAllByRole("combobox", { name: "Role" })[0]!;
    fireEvent.change(select, { target: { value: "viewer" } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Actions" })[0]!, {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await waitFor(() => expect(removeCollaborator).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Cancel invite" }));
    await waitFor(() => expect(cancelInvite).toHaveBeenCalled());
  });
});

describe("VersionsPanel extras", () => {
  const emptyFlow = parseFlow({});

  it("ignores blank version submissions", async () => {
    renderVersions();
    fireEvent.submit(screen.getByPlaceholderText("Version name").closest("form")!);
    expect(createBotVersion).not.toHaveBeenCalled();
  });

  it("restores a snapshot whose blocks were already loaded", async () => {
    const { onRestoreVersion } = renderVersions();
    const card = (await screen.findByText("First version")).closest("button")!;
    fireEvent.click(card);
    await screen.findByText(/Standalone text/);

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Restore$/ }));
    expect(onRestoreVersion).toHaveBeenCalled();
  });

  it("ignores a second restore request while the first is loading", async () => {
    let finish: (value: unknown) => void = () => {};
    vi.mocked(getBotVersion).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
    );
    renderVersions();
    const restore = await screen.findByRole("button", { name: "Restore" });
    fireEvent.click(restore);
    fireEvent.click(restore);
    expect(getBotVersion).toHaveBeenCalledTimes(1);
    finish({ ...versionRow, flow: sampleFlow });
  });

  it("reports restore loading errors", async () => {
    vi.mocked(getBotVersion).mockRejectedValue(new Error("appError:notFound") as never);
    renderVersions();
    fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    vi.mocked(getBotVersion).mockResolvedValue(null as never);
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });

  it("handles an expanded snapshot that fails to load", async () => {
    vi.mocked(getBotVersion).mockRejectedValue(new Error("appError:notFound") as never);
    renderVersions();
    const card = (await screen.findByText("First version")).closest("button")!;
    fireEvent.click(card);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("shows an unparseable date and hides hosting when the bot is stopped", async () => {
    vi.mocked(listBotVersions).mockResolvedValue([
      { ...versionRow, created_at: "not-a-date" },
    ] as never);
    renderVersions({ hosting: { status: "stopped", versionId: "v1" } as never });
    expect(await screen.findByText("not-a-date")).toBeInTheDocument();
    expect(screen.queryByText("Hosted")).not.toBeInTheDocument();
  });

  it("disables hosting for an editor without the host grant", async () => {
    renderVersions({ role: "editor", permissions: NO_PERMISSIONS });
    const host = await screen.findAllByRole("button", { name: /Host/ });
    expect(host.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
  });

  it("renders summaries for empty and rich flows", async () => {
    const richFlow = parseFlow({
      init: [
        { id: "i1", type: "commands_menu", all: false, commands: ["c1", "gone"] },
        { id: "i2", type: "db_init", tables: [{ name: "users", columns: [] }] },
      ],
      commands: [
        {
          id: "c1",
          trigger: "message",
          name: "",
          description: "",
          blocks: [
            { id: "b1", type: "embed", title: "", description: "Only description" },
            { id: "b2", type: "message", text: "A".repeat(100) },
            {
              id: "b3",
              type: "http_request",
              method: "POST",
              url: "https://x.test",
              body: "",
              variable: "r",
            },
            { id: "b4", type: "set_role", action: "give", roleId: "role-1" },
            { id: "b5", type: "db_insert", table: "users", values: [] },
            {
              id: "b6",
              type: "db_get",
              table: "users",
              column: "id",
              conditions: [],
              variable: "v",
            },
            { id: "b7", type: "db_update", table: "users", values: [], conditions: [] },
            { id: "b8", type: "db_delete", table: "users", conditions: [] },
            {
              id: "b9",
              type: "fsm_if",
              step: "s1",
              blocks: [{ id: "b10", type: "set_variable", variable: "x", value: "1" }],
            },
            { id: "b11", type: "admin_if", permission: "stats", blocks: [] },
          ],
        },
      ],
    });

    const { unmount } = renderVersions({ flow: emptyFlow });
    fireEvent.click(screen.getByText("Current"));
    expect(screen.getByText("No blocks")).toBeInTheDocument();
    unmount();

    vi.mocked(getBotVersion).mockResolvedValue({ ...versionRow, flow: richFlow } as never);
    renderVersions({ flow: emptyFlow });
    const card = (await screen.findByText("First version")).closest("button")!;
    fireEvent.click(card);
    expect(await screen.findByText(/Only description/)).toBeInTheDocument();
    expect(screen.getAllByText(/users/).length).toBeGreaterThan(0);
    expect(screen.getByText(/POST https:\/\/x\.test/)).toBeInTheDocument();
  });
});

describe("AnalyticsPanel", () => {
  const emptySummary = {
    totalEvents: 0,
    totalMessages: 0,
    totalCommands: 0,
    totalCallbacks: 0,
    totalUsers: 0,
    topCommands: [],
    daily: [],
    firstEventAt: null,
    lastEventAt: null,
  };

  it("shows the empty state with the sandbox hint when there are no events", async () => {
    vi.mocked(getBotAnalytics).mockResolvedValue(emptySummary as never);
    wrap(<AnalyticsPanel botId="b1" active />);
    expect(await screen.findByText("No events yet")).toBeInTheDocument();
    expect(screen.getByText(/sandbox is not counted/i)).toBeInTheDocument();
  });

  it("keeps the header compact: title only, no subtitle or footer hint", async () => {
    vi.mocked(getBotAnalytics).mockResolvedValue(emptySummary as never);
    wrap(<AnalyticsPanel botId="b1" active />);
    expect(await screen.findByText("Analytics")).toBeInTheDocument();
    expect(screen.queryByText(en.analytics.subtitle)).not.toBeInTheDocument();
    expect(screen.queryByText(en.analytics.hint)).not.toBeInTheDocument();
  });

  it("renders all-time counters, top commands and daily bars", async () => {
    const today = new Date().toISOString().slice(0, 10);
    vi.mocked(getBotAnalytics).mockResolvedValue({
      totalEvents: 42,
      totalMessages: 30,
      totalCommands: 8,
      totalCallbacks: 4,
      totalUsers: 7,
      topCommands: [
        { kind: "command", command: "start", count: 8 },
        { kind: "callback", command: "menu", count: 4 },
      ],
      daily: [
        { date: "2026-01-01", count: 3 },
        { date: today, count: 5 },
      ],
      firstEventAt: "2026-01-01T10:00:00.000Z",
      lastEventAt: "2026-01-02T11:00:00.000Z",
    } as never);
    wrap(<AnalyticsPanel botId="b1" active />);
    expect(await screen.findByText("30")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("start")).toBeInTheDocument();
    expect(screen.getByText("menu")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /2026-01-01: 3/ })).toBeInTheDocument();
    expect(chartSpy.barChart.at(-1)?.data).toEqual([
      { date: "2026-01-01", count: 3 },
      { date: today, count: 5 },
    ]);
  });

  it("shows the empty state when the analytics query fails", async () => {
    vi.mocked(getBotAnalytics).mockRejectedValue(new Error("appError:forbidden") as never);
    wrap(<AnalyticsPanel botId="b1" active />);
    expect(await screen.findByText("No events yet")).toBeInTheDocument();
  });

  it("labels today and yesterday bars and falls back for blank command names", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    vi.mocked(getBotAnalytics).mockResolvedValue({
      totalEvents: 4,
      totalMessages: 1,
      totalCommands: 2,
      totalCallbacks: 1,
      totalUsers: 2,
      topCommands: [{ kind: "command", command: "", count: 2 }],
      daily: [
        { date: yesterday, count: 1 },
        { date: new Date().toISOString().slice(0, 10), count: 3 },
      ],
      firstEventAt: "not-a-date",
      lastEventAt: null,
    } as never);
    wrap(<AnalyticsPanel botId="b1" active />);

    await screen.findByText("First event");
    const formatter = chartSpy.xAxis.at(-1)?.tickFormatter;
    expect(formatter?.(yesterday)).toBe("Yesterday");
    expect(formatter?.(new Date().toISOString().slice(0, 10))).toBe("Today");
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("not-a-date")).toBeInTheDocument();
  });

  it("refetches with the selected period when the user picks 30 or 90 days", async () => {
    vi.mocked(getBotAnalytics).mockResolvedValue({
      ...emptySummary,
      totalEvents: 1,
      daily: [{ date: "2026-01-01", count: 1 }],
    } as never);
    wrap(<AnalyticsPanel botId="b1" active />);
    await screen.findByRole("img", { name: /2026-01-01: 1/ });
    expect(vi.mocked(getBotAnalytics)).toHaveBeenCalledWith({ data: { botId: "b1", days: 7 } });

    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    await waitFor(() =>
      expect(vi.mocked(getBotAnalytics)).toHaveBeenCalledWith({
        data: { botId: "b1", days: 30 },
      }),
    );
    expect(screen.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "90 days" }));
    await waitFor(() =>
      expect(vi.mocked(getBotAnalytics)).toHaveBeenCalledWith({
        data: { botId: "b1", days: 90 },
      }),
    );
  });

  it("refetches from the refresh button and when the tab becomes active", async () => {
    vi.mocked(getBotAnalytics).mockResolvedValue(emptySummary as never);
    const { rerender } = wrap(<AnalyticsPanel botId="b1" active={false} />);
    await screen.findByText("No events yet");
    const afterMount = vi.mocked(getBotAnalytics).mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(vi.mocked(getBotAnalytics).mock.calls.length).toBeGreaterThan(afterMount),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={qc}>
        <LocaleProvider initialLocale="en">
          <AnalyticsPanel botId="b1" active />
        </LocaleProvider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(vi.mocked(getBotAnalytics).mock.calls.length).toBeGreaterThan(afterMount + 1),
    );
  });
});

describe("VersionsPanel: remaining preview branches", () => {
  it("summarizes http, roles, db tables, embeds and commands menus with missing standalone blocks", () => {
    const oddFlow = {
      ...sampleFlow,
      standaloneBlocks: undefined,
      init: [
        {
          id: "i1",
          type: "db_init",
          tables: [
            { name: "users", columns: [] },
            { name: "scores", columns: [] },
          ],
        },
        { id: "i2", type: "commands_menu", all: true, commands: [] },
        { id: "i3", type: "commands_menu", all: false, commands: ["c1", "missing"] },
      ],
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "h1",
              type: "http_request",
              method: "POST",
              url: "https://example.com/api",
              body: "",
            },
            { id: "r1", type: "set_role", action: "add", roleId: "777" },
            { id: "d1", type: "db_insert", table: "users", values: [] },
            { id: "d2", type: "db_update", table: "users", values: [], conditions: [] },
            { id: "d3", type: "db_delete", table: "users", conditions: [] },
            {
              id: "d4",
              type: "db_get",
              table: "scores",
              column: "id",
              variable: "x",
              conditions: [],
            },
            { id: "e1", type: "embed", title: "", description: "Fallback description" },
          ],
        },
      ],
    } as unknown as Flow;
    renderVersions({ flow: oddFlow });
    fireEvent.click(screen.getByText("Current"));
    expect(screen.getByText(/POST https:\/\/example.com\/api/)).toBeInTheDocument();
    expect(screen.getByText(/777/)).toBeInTheDocument();
    expect(screen.getByText(/users, scores/)).toBeInTheDocument();
    expect(screen.getByText(/Fallback description/)).toBeInTheDocument();
    expect(screen.getByText(/· \*/)).toBeInTheDocument();
    expect(screen.getByText(/start, missing/)).toBeInTheDocument();
  });
});

describe("VersionsPanel: unknown block fallbacks", () => {
  it("falls back to raw type labels and summaries for unknown init and command blocks", () => {
    const weirdFlow = {
      ...sampleFlow,
      init: [{ id: "i1", type: "mystery_init" }],
      standaloneBlocks: [],
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [{ id: "b1", type: "mystery_block" }],
        },
      ],
    } as unknown as Flow;
    renderVersions({ flow: weirdFlow });
    fireEvent.click(screen.getByText("Current"));
    expect(screen.getAllByText(/mystery_init/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/mystery_block/).length).toBeGreaterThan(0);
  });
});
