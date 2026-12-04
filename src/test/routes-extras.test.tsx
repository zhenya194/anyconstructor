import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(),
  signOut: vi.fn(),
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  signOutEverywhere: vi.fn(),
  updateDisplayName: vi.fn(),
  updateLocale: vi.fn(),
  updatePassword: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock("@/lib/bots", () => ({
  createBot: vi.fn(),
  deleteBot: vi.fn(),
  listBots: vi.fn(),
  renameBot: vi.fn(),
  createBotFromPublicTemplate: vi.fn(),
}));

vi.mock("@/lib/user-templates", () => ({
  listUserTemplates: vi.fn(),
  deleteUserTemplate: vi.fn(),
}));

import { toast } from "sonner";
import * as auth from "@/lib/auth";
import * as bots from "@/lib/bots";
import * as templatesApi from "@/lib/user-templates";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow } from "@/lib/flow";
import { reviewCopy } from "@/lib/i18n/review-copy";
import { Route as DashboardRoute } from "@/routes/_authenticated/dashboard";
import { Route as AccountRoute } from "@/routes/_authenticated/account";
import { Route as SessionsRoute } from "@/routes/_authenticated/sessions";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "Ada",
  is_admin: false,
  locale: "en",
};

const bot = (
  id: string,
  name: string,
  overrides: Partial<{ platform: "telegram" | "discord"; role: string }> = {},
) => ({
  id,
  user_id: "u1",
  name,
  platform: overrides.platform ?? "telegram",
  username: null,
  is_active: false,
  created_at: `2026-01-0${id.slice(-1)}T00:00:00.000Z`,
  updated_at: `2026-01-0${id.slice(-1)}T00:00:00.000Z`,
  flow: parseFlow({ commands: [] }),
  role: overrides.role ?? "owner",
});

const template = (id: string, visibility: "private" | "public", status: "approved" | "pending" | "rejected") => ({
  id,
  name: `Template ${id}`,
  platform: "telegram" as const,
  description: "",
  features: [],
  commandCount: 2,
  visibility,
  status,
  created_at: "",
});

function renderPage(Component: React.ComponentType | undefined) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{Component ? <Component /> : null}</LocaleProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  routerState.context = { user };
  routerState.params = {};
  routerState.invalidate.mockResolvedValue(undefined);
  vi.mocked(auth.signOut).mockResolvedValue({ ok: true } as never);
  vi.mocked(auth.listSessions).mockResolvedValue([]);
  vi.mocked(bots.listBots).mockResolvedValue([]);
  vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([]);
});

describe("dashboard template list", () => {
  it("shows visibility and moderation badges and selects a template", async () => {
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
      template("2", "public", "pending"),
      template("3", "public", "rejected"),
    ] as never);
    const review = reviewCopy("en");

    renderPage(DashboardRoute.options.component);

    expect(await screen.findByText("Template 1")).toBeInTheDocument();
    expect(screen.getByText(en.dashboard.templatePrivate)).toBeInTheDocument();
    expect(screen.getAllByText(en.dashboard.templatePublic).length).toBeGreaterThan(0);
    expect(screen.getByText(review.pending)).toBeInTheDocument();
    expect(screen.getByText(review.rejected)).toBeInTheDocument();

    const toggle = screen.getByText(en.dashboard.myTemplates).closest("button")!;
    fireEvent.click(toggle);
    fireEvent.click(toggle);

    const pendingCard = screen.getByText("Template 2").closest("button")!;
    fireEvent.click(pendingCard);
    expect(pendingCard).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps a template when the delete confirmation is dismissed", async () => {
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
    ] as never);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPage(DashboardRoute.options.component);

    fireEvent.click(await screen.findByLabelText(en.dashboard.deleteTemplate));
    expect(templatesApi.deleteUserTemplate).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(screen.getByLabelText(en.dashboard.deleteTemplate));
    await waitFor(() => expect(templatesApi.deleteUserTemplate).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.dashboard.templateDeleted);
  });

  it("reports template deletion errors", async () => {
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
    ] as never);
    vi.mocked(templatesApi.deleteUserTemplate).mockRejectedValue(
      new Error("appError:unauthorized") as never,
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage(DashboardRoute.options.component);

    fireEvent.click(await screen.findByLabelText(en.dashboard.deleteTemplate));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("dashboard roles and states", () => {
  it("hides owner controls for shared bots", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([
      bot("b1", "Readonly", { role: "viewer" }),
      bot("b2", "Editor bot", { role: "editor", platform: "discord" }),
    ] as never);
    renderPage(DashboardRoute.options.component);

    expect(await screen.findByText("Readonly")).toBeInTheDocument();
    expect(screen.getAllByLabelText(en.dashboard.rename)).toHaveLength(1);
    expect(screen.queryByText(en.dashboard.delete)).not.toBeInTheDocument();
    expect(screen.getByText(en.collab.roleViewer)).toBeInTheDocument();
    expect(screen.getByText(en.collab.sharedBadge)).toBeInTheDocument();
  });

  it("shows the loading state while bots resolve", () => {
    vi.mocked(bots.listBots).mockReturnValue(new Promise(() => {}) as never);
    renderPage(DashboardRoute.options.component);
    expect(screen.getByText(en.dashboard.loading)).toBeInTheDocument();
  });

  it("clears filters from the empty results state", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")] as never);
    renderPage(DashboardRoute.options.component);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(en.dashboard.searchPlaceholder), {
      target: { value: "zzz" },
    });
    expect(await screen.findByText(en.dashboard.noResults)).toBeInTheDocument();
    fireEvent.click(screen.getAllByText(en.dashboard.clearFilters)[0]!);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });

  it("cancels a rename with Escape and ignores blank names", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")] as never);
    renderPage(DashboardRoute.options.component);

    fireEvent.click((await screen.findAllByLabelText(en.dashboard.rename))[0]!);
    const input = screen.getByLabelText(en.dashboard.rename);
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.getByLabelText(en.dashboard.renameSave)).toBeDisabled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText(en.dashboard.renameSave)).not.toBeInTheDocument();
  });

  it("reports rename and create failures", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")] as never);
    vi.mocked(bots.renameBot).mockRejectedValue(new Error("appError:unauthorized") as never);
    vi.mocked(bots.createBot).mockRejectedValue(new Error("appError:botNameTooLong") as never);
    renderPage(DashboardRoute.options.component);

    fireEvent.click((await screen.findAllByLabelText(en.dashboard.rename))[0]!);
    fireEvent.change(screen.getByLabelText(en.dashboard.rename), { target: { value: "New" } });
    fireEvent.click(screen.getByLabelText(en.dashboard.renameSave));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    fireEvent.change(screen.getByPlaceholderText(en.dashboard.botNamePlaceholder), {
      target: { value: "Fresh" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.createBot }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });
});

describe("account page errors", () => {
  it("reports failures for name, password, locale and deletion", async () => {
    vi.mocked(auth.updateDisplayName).mockRejectedValue(new Error("appError:unauthorized") as never);
    vi.mocked(auth.updatePassword).mockRejectedValue(new Error("appError:wrongPassword") as never);
    vi.mocked(auth.updateLocale).mockRejectedValue(new Error("appError:invalidLocale") as never);
    vi.mocked(auth.deleteAccount).mockRejectedValue(new Error("appError:wrongPassword") as never);

    renderPage(AccountRoute.options.component);

    fireEvent.change(screen.getByPlaceholderText(en.account.namePlaceholder), {
      target: { value: "Grace" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveName }));
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalled());

    fireEvent.change(screen.getByPlaceholderText(en.account.currentPasswordPlaceholder), {
      target: { value: "old" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.account.newPasswordPlaceholder), {
      target: { value: "new" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.updatePassword }));
    await waitFor(() => expect(auth.updatePassword).toHaveBeenCalled());

    const localeSelect = screen.getByRole("combobox");
    fireEvent.change(localeSelect, { target: { value: "de" } });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveLanguage }));
    await waitFor(() => expect(auth.updateLocale).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: en.account.deleteAccount }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByPlaceholderText(en.account.deleteAccountPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: en.account.deleteAccountForever }));
    await waitFor(() => expect(auth.deleteAccount).toHaveBeenCalled());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("sessions extra states", () => {
  const base = {
    id: "s1",
    created_at: "2026-01-01T10:00:00.000Z",
    expires_at: "2026-02-01T10:00:00.000Z",
    ip: "8.8.8.8",
    user_agent: "Mozilla/5.0 (Windows NT 10.0) Firefox/120.0",
    last_seen: new Date().toISOString(),
    current: false,
  };

  it("renders unknown devices and invalid timestamps", async () => {
    vi.mocked(auth.listSessions).mockResolvedValue([
      { ...base, id: "a", user_agent: null, last_seen: null, created_at: "not-a-date" },
      { ...base, id: "b", user_agent: "curl/8", last_seen: "2000-01-01T00:00:00.000Z" },
      { ...base, id: "c", expires_at: "bad", last_seen: "bad" },
    ] as never);
    renderPage(SessionsRoute.options.component);

    expect(await screen.findByText(en.sessions.title)).toBeInTheDocument();
    expect((await screen.findAllByText(en.sessions.unknownDevice)).length).toBeGreaterThan(0);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("revokes the current session and signs out", async () => {
    vi.mocked(auth.listSessions).mockResolvedValue([{ ...base, current: true }] as never);
    vi.mocked(auth.revokeSession).mockResolvedValue({ ok: true } as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage(SessionsRoute.options.component);

    fireEvent.click(await screen.findByText(en.sessions.revoke));
    await waitFor(() => expect(auth.revokeSession).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });

  it("reports revoke and sign-out failures", async () => {
    vi.mocked(auth.listSessions).mockResolvedValue([base] as never);
    vi.mocked(auth.revokeSession).mockRejectedValue(new Error("appError:invalidSession") as never);
    vi.mocked(auth.signOutEverywhere).mockRejectedValue(new Error("appError:unauthorized") as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage(SessionsRoute.options.component);

    fireEvent.click(await screen.findByText(en.sessions.revoke));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: en.sessions.signOutEverywhere }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });

  it("does nothing when signing out everywhere is cancelled", async () => {
    vi.mocked(auth.listSessions).mockResolvedValue([base] as never);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPage(SessionsRoute.options.component);

    await screen.findByText(en.sessions.revoke);
    fireEvent.click(screen.getByRole("button", { name: en.sessions.signOutEverywhere }));
    expect(auth.signOutEverywhere).not.toHaveBeenCalled();
  });
});
