import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow } from "@/lib/flow";
import { reviewCopy } from "@/lib/i18n/review-copy";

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

vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  getSessionUser: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmEmailCode: vi.fn(),
  resendEmailCode: vi.fn(),
  signOut: vi.fn(),
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  signOutEverywhere: vi.fn(),
  checkPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  deleteAccount: vi.fn(),
  exportAccountData: vi.fn(),
  requestEmailChange: vi.fn(),
  confirmEmailChange: vi.fn(),
  resendEmailChangeCode: vi.fn(),
  updateDisplayName: vi.fn(),
  updateLocale: vi.fn(),
  getNotificationSettings: vi.fn(async () => ({ botDownEmail: true })),
  updateNotificationSettings: vi.fn(
    async (input: { data: { botDownEmail: boolean } }) => input.data,
  ),
  updatePassword: vi.fn(),
}));

vi.mock("@/lib/bots", () => ({
  createBot: vi.fn(),
  deleteBot: vi.fn(),
  listBots: vi.fn(),
  renameBot: vi.fn(),
  createBotFromPublicTemplate: vi.fn(),
  saveBotFlow: vi.fn(),
}));

vi.mock("@/lib/user-templates", () => ({
  listUserTemplates: vi.fn(),
  deleteUserTemplate: vi.fn(),
  updateUserTemplate: vi.fn(),
  listMarketplaceTemplates: vi.fn(),
  saveMarketplaceTemplate: vi.fn(),
  getPublicTemplateDetails: vi.fn(),
  listTemplateReviews: vi.fn(),
  submitTemplateReview: vi.fn(),
  deleteTemplateReview: vi.fn(),
  MAX_REVIEW_COMMENT: 1000,
}));

vi.mock("@/lib/admin", () => ({
  getHostingAdminData: vi.fn(),
  listTemplateReviews: vi.fn(),
  reviewTemplate: vi.fn(),
  saveHostingSettings: vi.fn(),
  listReviewComments: vi.fn(async () => []),
  deleteReviewComment: vi.fn(async () => ({ ok: true })),
}));

import { toast } from "sonner";
import * as auth from "@/lib/auth";
import * as bots from "@/lib/bots";
import * as templatesApi from "@/lib/user-templates";
import * as adminApi from "@/lib/admin";
import { downloadBlob } from "@/lib/download";
import { Route as DashboardRoute } from "@/routes/_authenticated/dashboard";
import { Route as AccountRoute } from "@/routes/_authenticated/account";
import { Route as SessionsRoute } from "@/routes/_authenticated/sessions";
import { Route as AdminRoute } from "@/routes/_authenticated/admin";
import { Route as AuthRoute } from "@/routes/auth";
import { Route as MarketplaceRoute } from "@/routes/marketplace";
import { Route as TemplateRoute } from "@/routes/templates.$id";
import { Route as ResetPasswordRoute } from "@/routes/reset-password.$token";
import { Route as IndexRoute } from "@/routes/index";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "Ada",
  is_admin: true,
  locale: "en",
};

const bot = (id: string, name: string, platform: "telegram" | "discord" = "telegram") => ({
  id,
  user_id: "u1",
  name,
  platform,
  username: null,
  is_active: false,
  created_at: `2026-01-0${id.slice(-1)}T00:00:00.000Z`,
  updated_at: `2026-01-0${id.slice(-1)}T00:00:00.000Z`,
  flow: parseFlow({ commands: [] }),
  role: "owner" as const,
});

const savedTemplate = {
  id: "custom:1",
  name: "Saved flow",
  platform: "telegram",
  description: "A saved flow",
  features: [],
  commandCount: 2,
  visibility: "private" as const,
  status: "approved" as const,
  rating: 0,
  ratingCount: 0,
  created_at: "",
};

function renderPage(component: React.ComponentType | undefined) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Component = component;
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{Component ? <Component /> : null}</LocaleProvider>
    </QueryClientProvider>,
  );
}

function setup() {
  routerState.context = { user };
  routerState.params = {};
  routerState.navigate.mockReset();
  routerState.invalidate.mockReset();
  routerState.invalidate.mockResolvedValue(undefined);
  vi.mocked(auth.getSessionUser).mockResolvedValue(null);
  vi.mocked(auth.signOut).mockResolvedValue({ ok: true } as never);
  vi.mocked(auth.listSessions).mockResolvedValue([]);
  vi.mocked(bots.listBots).mockResolvedValue([]);
  vi.mocked(bots.createBot).mockResolvedValue(bot("b1", "New bot"));
  vi.mocked(bots.createBotFromPublicTemplate).mockResolvedValue(bot("b9", "Made"));
  vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([]);
  vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([]);
  vi.mocked(templatesApi.listTemplateReviews).mockResolvedValue({
    average: 0,
    count: 0,
    reviews: [],
  });
  vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([]);
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("Dashboard page", () => {
  it("lists bots, filters them and runs the rename/delete actions", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha"), bot("b2", "Beta", "discord")]);
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([savedTemplate]);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderPage(DashboardRoute.options.component);

    expect(await screen.findByText(en.dashboard.greeting("Ada"))).toBeInTheDocument();
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();

    const search = screen.getByPlaceholderText(en.dashboard.searchPlaceholder);
    fireEvent.change(search, { target: { value: "alp" } });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle(en.dashboard.clearFilters));

    fireEvent.click(screen.getAllByRole("button", { name: en.dashboard.rename })[0]!);
    const renameField = screen.getAllByLabelText(en.dashboard.rename)[0]!;
    fireEvent.change(renameField, { target: { value: "Alpha 2" } });
    fireEvent.click(screen.getByLabelText(en.dashboard.renameSave));
    await waitFor(() => expect(bots.renameBot).toHaveBeenCalled());

    fireEvent.click(screen.getAllByText(en.dashboard.delete)[0]!);
    await waitFor(() => expect(bots.deleteBot).toHaveBeenCalled());

    fireEvent.click(screen.getByText(en.dashboard.signOut));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });

  it("creates a bot from the form and deletes a saved template", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")]);
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([savedTemplate]);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderPage(DashboardRoute.options.component);

    const nameInput = screen.getByPlaceholderText(en.dashboard.botNamePlaceholder);
    fireEvent.change(nameInput, { target: { value: "Fresh bot" } });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.createBot }));
    await waitFor(() => expect(bots.createBot).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.dashboard.botCreated);

    fireEvent.click(screen.getByLabelText(en.dashboard.deleteTemplate));
    await waitFor(() => expect(templatesApi.deleteUserTemplate).toHaveBeenCalled());
  });

  it("shows the empty state when there are no bots", async () => {
    renderPage(DashboardRoute.options.component);
    expect(await screen.findByText(en.dashboard.noBots)).toBeInTheDocument();
  });

  it("colors the Telegram switch pill blue and the Discord switch pill purple", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha"), bot("b2", "Beta", "discord")]);
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([]);

    renderPage(DashboardRoute.options.component);
    await screen.findByText("Alpha");

    const formGroup = screen.getByRole("group", {
      name: en.dashboard.botNamePlaceholder,
    });
    const formPill = () => formGroup.querySelector("span[aria-hidden]")!;
    expect(formPill()).toHaveClass("bg-sky-500");

    fireEvent.click(within(formGroup).getByRole("button", { name: "Discord" }));
    expect(formPill()).toHaveClass("bg-violet-500");

    fireEvent.click(within(formGroup).getByRole("button", { name: "Telegram" }));
    expect(formPill()).toHaveClass("bg-sky-500");

    const filterGroup = screen.getByRole("group", { name: en.dashboard.filterAll });
    const filterPill = () => filterGroup.querySelector("span[aria-hidden]")!;
    expect(filterPill()).toHaveClass("bg-primary");

    fireEvent.click(within(filterGroup).getByRole("button", { name: /Discord/ }));
    expect(filterPill()).toHaveClass("bg-violet-500");

    fireEvent.click(within(filterGroup).getByRole("button", { name: /Telegram/ }));
    expect(filterPill()).toHaveClass("bg-sky-500");
  });
});

describe("Auth page", () => {
  it("signs in, verifies the emailed code and navigates to the dashboard", async () => {
    vi.mocked(auth.signIn).mockResolvedValue({
      requiresVerification: true,
      email: "user@example.com",
      challengeId: "c1",
      devCode: "123456",
    });

    renderPage(AuthRoute.options.component);

    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));

    await waitFor(() => expect(auth.signIn).toHaveBeenCalled());
    expect(await screen.findByText(en.auth.verifyTitle)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(en.auth.verifyCodeLabel), {
      target: { value: "123456" },
    });
    vi.mocked(auth.confirmEmailCode).mockResolvedValue({
      id: "u1",
      email: "user@example.com",
      locale: "en",
    } as never);
    fireEvent.click(screen.getByRole("button", { name: en.auth.verifyBtn }));

    await waitFor(() => expect(auth.confirmEmailCode).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true });
  });

  it("resends the code and can go back to the sign-in form", async () => {
    vi.mocked(auth.signIn).mockResolvedValue({
      requiresVerification: true,
      email: "user@example.com",
      challengeId: "c1",
      devCode: null,
    });
    vi.mocked(auth.resendEmailCode).mockResolvedValue({ ok: true, devCode: "654321" });

    renderPage(AuthRoute.options.component);
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    await screen.findByText(en.auth.verifyTitle);

    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    await waitFor(() => expect(auth.resendEmailCode).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.auth.resendSent);

    fireEvent.click(screen.getByRole("button", { name: en.auth.changeEmail }));
    expect(screen.getByRole("button", { name: en.auth.signInBtn })).toBeInTheDocument();
  });

  it("switches to sign-up and requests a password reset", async () => {
    vi.mocked(auth.requestPasswordReset).mockResolvedValue({ token: null } as never);

    renderPage(AuthRoute.options.component);

    fireEvent.click(screen.getByRole("button", { name: en.auth.forgotPassword }));
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.sendResetLink }));

    await waitFor(() => expect(auth.requestPasswordReset).toHaveBeenCalled());
    expect(await screen.findByText(en.auth.resetIfExists)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en.auth.backToSignIn }));
    expect(screen.getByRole("button", { name: en.auth.signInBtn })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.auth.signUpBtn }));
    expect(screen.getByPlaceholderText(en.auth.namePlaceholder)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    expect(screen.getByRole("button", { name: en.auth.signInBtn })).toBeInTheDocument();
  });
});

describe("Account page", () => {
  it("saves the display name, locale and password", async () => {
    vi.mocked(auth.updateDisplayName).mockResolvedValue({ ok: true } as never);
    vi.mocked(auth.updateLocale).mockResolvedValue({ ok: true } as never);
    vi.mocked(auth.updatePassword).mockResolvedValue({ ok: true } as never);

    renderPage(AccountRoute.options.component);

    fireEvent.change(screen.getByPlaceholderText(en.account.namePlaceholder), {
      target: { value: "Grace" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveName }));
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.account.nameSaved);

    fireEvent.change(screen.getByPlaceholderText(en.account.currentPasswordPlaceholder), {
      target: { value: "old-pass" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.account.newPasswordPlaceholder), {
      target: { value: "new-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.updatePassword }));
    await waitFor(() => expect(auth.updatePassword).toHaveBeenCalled());

    const localeSelect = screen.getByRole("combobox");
    fireEvent.change(localeSelect, { target: { value: "de" } });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveLanguage }));
    await waitFor(() => expect(auth.updateLocale).toHaveBeenCalled());
  });

  it("requests and confirms an email change", async () => {
    routerState.context = { user: { ...user, is_admin: false } };
    vi.mocked(auth.requestEmailChange).mockResolvedValue({
      challengeId: "c1",
      email: "new@example.com",
      devCode: "ABC123",
    } as never);
    vi.mocked(auth.confirmEmailChange).mockResolvedValue({
      ...user,
      is_admin: false,
      email: "new@example.com",
    } as never);

    renderPage(AccountRoute.options.component);

    const emailInput = screen.getByPlaceholderText(en.account.newEmailPlaceholder);
    const emailForm = emailInput.closest("form")!;
    fireEvent.change(emailInput, { target: { value: "new@example.com" } });
    fireEvent.change(
      within(emailForm).getByPlaceholderText(en.account.currentPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.click(within(emailForm).getByRole("button", { name: en.account.sendCode }));

    await waitFor(() =>
      expect(auth.requestEmailChange).toHaveBeenCalledWith({
        data: { email: "new@example.com", password: "secret" },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.account.emailChangeSent);
    expect(await screen.findByText(en.auth.devCodeNote("ABC123"))).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(en.account.emailCodeLabel), {
      target: { value: "abc123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.confirmEmailChange }));

    await waitFor(() =>
      expect(auth.confirmEmailChange).toHaveBeenCalledWith({
        data: { challengeId: "c1", code: "ABC123" },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.account.emailChanged);
    expect(routerState.invalidate).toHaveBeenCalled();
  });

  it("resends and cancels a pending email change", async () => {
    routerState.context = { user: { ...user, is_admin: false } };
    vi.mocked(auth.requestEmailChange).mockResolvedValue({
      challengeId: "c1",
      email: "new@example.com",
      devCode: null,
    } as never);
    vi.mocked(auth.resendEmailChangeCode).mockResolvedValue({
      ok: true,
      devCode: "NEW123",
    } as never);

    renderPage(AccountRoute.options.component);

    const emailInput = screen.getByPlaceholderText(en.account.newEmailPlaceholder);
    const emailForm = emailInput.closest("form")!;
    fireEvent.change(emailInput, { target: { value: "new@example.com" } });
    fireEvent.change(
      within(emailForm).getByPlaceholderText(en.account.currentPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.click(within(emailForm).getByRole("button", { name: en.account.sendCode }));

    await screen.findByLabelText(en.account.emailCodeLabel);
    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));

    await waitFor(() =>
      expect(auth.resendEmailChangeCode).toHaveBeenCalledWith({ data: { challengeId: "c1" } }),
    );
    expect(await screen.findByText(en.auth.devCodeNote("NEW123"))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.account.cancelEmailChange }));
    expect(screen.getByPlaceholderText(en.account.newEmailPlaceholder)).toBeInTheDocument();
  });

  it("downloads the account data export and reports failures", async () => {
    vi.mocked(auth.exportAccountData).mockResolvedValue({
      filename: "account.json",
      content: '{"account":{"id":"u1"}}',
    } as never);

    renderPage(AccountRoute.options.component);
    fireEvent.click(screen.getByRole("button", { name: en.account.exportData }));

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
    const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    expect(filename).toBe("account.json");
    expect(await (blob as Blob).text()).toBe('{"account":{"id":"u1"}}');
    expect(toast.success).toHaveBeenCalledWith(en.account.exportReady);

    vi.mocked(auth.exportAccountData).mockRejectedValueOnce(
      new Error("appError:unauthorized") as never,
    );
    fireEvent.click(screen.getByRole("button", { name: en.account.exportData }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("closes the delete dialog with Escape and clears the password", async () => {
    renderPage(AccountRoute.options.component);
    fireEvent.click(screen.getByRole("button", { name: en.account.deleteAccount }));
    const dialog = await screen.findByRole("dialog");
    const password = within(dialog).getByPlaceholderText(
      en.account.deleteAccountPasswordPlaceholder,
    );
    fireEvent.change(password, { target: { value: "secret" } });

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: en.account.deleteAccount }));
    const reopened = await screen.findByRole("dialog");
    expect(
      within(reopened).getByPlaceholderText(en.account.deleteAccountPasswordPlaceholder),
    ).toHaveValue("");
  });

  it("opens the delete dialog and deletes the account", async () => {
    vi.mocked(auth.deleteAccount).mockResolvedValue({ ok: true } as never);

    renderPage(AccountRoute.options.component);

    fireEvent.click(screen.getByRole("button", { name: en.account.deleteAccount }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByPlaceholderText(en.account.deleteAccountPasswordPlaceholder),
      {
        target: { value: "secret" },
      },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: en.account.deleteAccountForever }));

    await waitFor(() => expect(auth.deleteAccount).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/", replace: true });
  });

  it("closes the delete dialog without deleting", async () => {
    renderPage(AccountRoute.options.component);
    fireEvent.click(screen.getByRole("button", { name: en.account.deleteAccount }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByPlaceholderText(en.account.deleteAccountPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: en.account.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it("ignores a second submit while a save is still in flight", async () => {
    vi.mocked(auth.updateDisplayName).mockReturnValue(new Promise(() => {}) as never);
    vi.mocked(auth.updatePassword).mockReturnValue(new Promise(() => {}) as never);
    vi.mocked(auth.updateLocale).mockReturnValue(new Promise(() => {}) as never);

    const nameView = renderPage(AccountRoute.options.component);
    const nameInput = screen.getByPlaceholderText(en.account.namePlaceholder);
    fireEvent.change(nameInput, { target: { value: "Grace" } });
    const nameForm = nameInput.closest("form")!;
    fireEvent.submit(nameForm);
    fireEvent.submit(nameForm);
    expect(auth.updateDisplayName).toHaveBeenCalledTimes(1);
    nameView.unmount();

    const passwordView = renderPage(AccountRoute.options.component);
    const current = screen.getByPlaceholderText(en.account.currentPasswordPlaceholder);
    fireEvent.change(current, { target: { value: "old" } });
    fireEvent.change(screen.getByPlaceholderText(en.account.newPasswordPlaceholder), {
      target: { value: "new-pass" },
    });
    const passwordForm = current.closest("form")!;
    fireEvent.submit(passwordForm);
    fireEvent.submit(passwordForm);
    expect(auth.updatePassword).toHaveBeenCalledTimes(1);
    passwordView.unmount();

    renderPage(AccountRoute.options.component);
    const localeForm = screen.getByRole("combobox").closest("form")!;
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "de" } });
    fireEvent.submit(localeForm);
    fireEvent.submit(localeForm);
    expect(auth.updateLocale).toHaveBeenCalledTimes(1);
  });
});

describe("Sessions page", () => {
  const session = {
    id: "s1",
    created_at: "2026-01-01T10:00:00.000Z",
    expires_at: "2026-02-01T10:00:00.000Z",
    ip: "8.8.8.8",
    user_agent: "Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/120.0",
    last_seen: new Date().toISOString(),
    current: true,
  };

  it("lists sessions, revokes one and signs out everywhere", async () => {
    vi.mocked(auth.listSessions).mockResolvedValue([
      session,
      { ...session, id: "s2", current: false, user_agent: null, ip: null, last_seen: null },
    ]);
    vi.mocked(auth.revokeSession).mockResolvedValue({ ok: true } as never);
    vi.mocked(auth.signOutEverywhere).mockResolvedValue({ ok: true } as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderPage(SessionsRoute.options.component);

    expect(await screen.findByText(en.sessions.title)).toBeInTheDocument();
    expect(await screen.findByText(en.sessions.current)).toBeInTheDocument();
    expect(screen.getAllByText(en.sessions.revoke)).toHaveLength(2);

    fireEvent.click(screen.getAllByText(en.sessions.revoke)[1]!);
    await waitFor(() => expect(auth.revokeSession).toHaveBeenCalledWith({ data: { id: "s2" } }));

    fireEvent.click(screen.getByRole("button", { name: en.sessions.signOutEverywhere }));
    await waitFor(() => expect(auth.signOutEverywhere).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });

  it("shows the empty state", async () => {
    renderPage(SessionsRoute.options.component);
    expect(await screen.findByText(en.sessions.empty)).toBeInTheDocument();
  });

  it("signs the current device out from the header button", async () => {
    vi.mocked(auth.signOut).mockResolvedValue({ ok: true } as never);
    renderPage(SessionsRoute.options.component);
    await screen.findByText(en.sessions.title);
    const signOutButton = screen
      .getAllByRole("button", { name: en.account.signOut })
      .find((el) => !el.getAttribute("title"))!;
    fireEvent.click(signOutButton);
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });
});

describe("Marketplace page", () => {
  const builtin = {
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "A quiz bot",
    features: [],
    commandCount: 3,
    visibility: "public" as const,
    status: "approved" as const,
    rating: 4.5,
    ratingCount: 2,
    created_at: "",
  };

  it("renders cards, filters them and opens the create dialog", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin]);

    renderPage(MarketplaceRoute.options.component);

    expect(await screen.findByText(en.dashboard.templates.quiz.name)).toBeInTheDocument();
    expect(screen.getByText(en.marketplace.free)).toBeInTheDocument();

    const search = screen.getByPlaceholderText(en.marketplace.searchPlaceholder);
    fireEvent.change(search, { target: { value: "nothing" } });
    expect(await screen.findByText(en.marketplace.noResults)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(en.marketplace.createFromTemplate)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
  });

  it("matches the template description as well as its name", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([
      { ...builtin, id: "custom:t1", name: "Alpha", description: "Unique xylophone phrase" },
    ]);

    renderPage(MarketplaceRoute.options.component);

    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    const search = screen.getByPlaceholderText(en.marketplace.searchPlaceholder);
    fireEvent.change(search, { target: { value: "xylophone" } });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText(en.marketplace.noResults)).toBeNull();
    fireEvent.change(search, { target: { value: "alpha" } });
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("saves a template to the dashboard", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin]);
    vi.mocked(templatesApi.saveMarketplaceTemplate).mockResolvedValue(savedTemplate);

    renderPage(MarketplaceRoute.options.component);
    fireEvent.click(await screen.findByRole("button", { name: en.marketplace.saveTemplate }));

    await waitFor(() => expect(templatesApi.saveMarketplaceTemplate).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(en.marketplace.templateSaved);
  });
});

describe("Template detail page", () => {
  it("renders the template outline and opens the use-template dialog", async () => {
    routerState.params = { id: "builtin:quiz" };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue({
      id: "builtin:quiz",
      name: "Quiz",
      platform: "telegram",
      description: "A quiz bot",
      features: ["Fast setup"],
      author: "",
      outline: {
        commands: [
          { trigger: "command", name: "start", description: "Begin", blocks: ["message"] },
        ],
        init: ["admin"],
        standalone: [],
      },
    });

    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText("Fast setup")).toBeInTheDocument();
    expect(screen.getByText("/start")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("shows the not-found state when the template does not exist", async () => {
    routerState.params = { id: "custom:missing" };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(null);

    renderPage(TemplateRoute.options.component);
    expect(await screen.findByText(en.marketplace.templateNotFound)).toBeInTheDocument();
  });
});

describe("Admin page", () => {
  it("renders hosting settings and reviews pending templates", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: {
        hosting: {
          telegramMemoryMb: 192,
          discordMemoryMb: 384,
          cpuPercent: 80,
          resourcePollMs: 15_000,
          stableMs: 60_000,
          maxRestartAttempts: 5,
          healthCheckMs: 30_000,
          healthFailureThreshold: 3,
          logKeepRows: 2_000,
          logRotateBytes: 5_000_000,
          logRotateFiles: 3,
          webhookEnabled: true,
        },
        pythonPath: "",
        ai: { provider: "openrouter", model: "" },
      },
      hostings: [
        {
          botId: "b1",
          botName: "Alpha",
          userEmail: "user@example.com",
          status: "running",
          pid: 42,
          mode: "process",
          restarts: 1,
          restartAttempts: 0,
          healthOk: true,
          healthCheckedAt: null,
          healthError: null,
          lastError: null,
          startedAt: null,
          logRows: 10,
        },
      ],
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
    });
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([
      {
        ...savedTemplate,
        name: "Pending flow",
        status: "pending",
        authorEmail: "author@example.com",
        commands: [{ trigger: "command", name: "start", description: "Begin" }],
      },
      {
        ...savedTemplate,
        id: "custom:2",
        name: "Approved flow",
        status: "approved",
        authorEmail: "author@example.com",
        commands: [],
      },
    ]);
    vi.mocked(adminApi.reviewTemplate).mockResolvedValue({ ok: true, status: "approved" });

    renderPage(AdminRoute.options.component);

    expect((await screen.findAllByText("Alpha")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Pending flow")).toBeInTheDocument();
    expect(screen.getByText("Approved flow")).toBeInTheDocument();
    expect(screen.getByText("/start")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: reviewCopy("en").admin.approve })[0]!);
    await waitFor(() => expect(adminApi.reviewTemplate).toHaveBeenCalled());
    expect(adminApi.saveHostingSettings).not.toHaveBeenCalled();
  });
});

describe("Reset password page", () => {
  it("checks the token, resets the password and shows the success state", async () => {
    routerState.params = { token: "tok" };
    vi.mocked(auth.checkPasswordReset).mockResolvedValue({ valid: true });
    vi.mocked(auth.resetPassword).mockResolvedValue({ ok: true } as never);

    renderPage(ResetPasswordRoute.options.component);

    expect(await screen.findByText(en.auth.resetTitle)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(en.auth.resetPasswordLabel), {
      target: { value: "new-secret" },
    });
    fireEvent.change(screen.getByLabelText(en.auth.resetRepeatLabel), {
      target: { value: "new-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.resetSubmit }));

    await waitFor(() => expect(auth.resetPassword).toHaveBeenCalled());
    expect(await screen.findByText(en.auth.resetSuccessTitle)).toBeInTheDocument();
  });

  it("shows the invalid state for a burnt link", async () => {
    routerState.params = { token: "bad" };
    vi.mocked(auth.checkPasswordReset).mockResolvedValue({ valid: false });

    renderPage(ResetPasswordRoute.options.component);
    expect(await screen.findByText(en.auth.resetInvalidTitle)).toBeInTheDocument();
  });
});

describe("Landing page", () => {
  it("renders the hero and features", () => {
    renderPage(IndexRoute.options.component);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(en.landing.heroTitle1);
    expect(screen.getByText(en.landing.featuresTitle)).toBeInTheDocument();
  });
});

describe("route heads and guards", () => {
  it("exposes metadata for landing, reset and authenticated pages", () => {
    for (const route of [
      IndexRoute,
      ResetPasswordRoute,
      AccountRoute,
      SessionsRoute,
      DashboardRoute,
      MarketplaceRoute,
      TemplateRoute,
    ]) {
      const head = (route.options.head as () => { meta: { title?: string }[] })();
      expect(head.meta[0]?.title).toBeTruthy();
    }
  });

  it("resolves an optional session for public pages", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null as never);
    const result = await (IndexRoute.options.beforeLoad as () => Promise<{ user: unknown }>)();
    expect(result.user).toBeNull();
    for (const route of [MarketplaceRoute, TemplateRoute]) {
      const loaded = await (route.options.beforeLoad as () => Promise<{ user: unknown }>)();
      expect(loaded.user).toBeNull();
    }
  });

  it("falls back to no user when the session probe fails", async () => {
    vi.mocked(auth.getSessionUser).mockRejectedValueOnce(new Error("offline"));
    const result = await (IndexRoute.options.beforeLoad as () => Promise<{ user: unknown }>)();
    expect(result.user).toBeNull();

    for (const route of [MarketplaceRoute, TemplateRoute]) {
      vi.mocked(auth.getSessionUser).mockRejectedValueOnce(new Error("offline"));
      const loaded = await (route.options.beforeLoad as () => Promise<{ user: unknown }>)();
      expect(loaded.user).toBeNull();
    }
  });
});

describe("reset password edge cases", () => {
  it("rejects mismatched passwords without calling the API", async () => {
    routerState.params = { token: "tok" };
    vi.mocked(auth.checkPasswordReset).mockResolvedValue({ valid: true });
    renderPage(ResetPasswordRoute.options.component);

    await screen.findByText(en.auth.resetTitle);
    fireEvent.change(screen.getByLabelText(en.auth.resetPasswordLabel), {
      target: { value: "one" },
    });
    fireEvent.change(screen.getByLabelText(en.auth.resetRepeatLabel), {
      target: { value: "two" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.resetSubmit }));
    expect(toast.error).toHaveBeenCalledWith(en.auth.resetMismatch);
    expect(auth.resetPassword).not.toHaveBeenCalled();
  });

  it("ignores a second submit while the reset request is in flight", async () => {
    routerState.params = { token: "tok" };
    vi.mocked(auth.checkPasswordReset).mockResolvedValue({ valid: true });
    vi.mocked(auth.resetPassword).mockReturnValue(new Promise(() => {}) as never);
    renderPage(ResetPasswordRoute.options.component);

    await screen.findByText(en.auth.resetTitle);
    const password = screen.getByLabelText(en.auth.resetPasswordLabel);
    fireEvent.change(password, { target: { value: "same" } });
    fireEvent.change(screen.getByLabelText(en.auth.resetRepeatLabel), {
      target: { value: "same" },
    });
    const form = password.closest("form")!;
    fireEvent.submit(form);
    await waitFor(() => expect(auth.resetPassword).toHaveBeenCalledTimes(1));
    fireEvent.submit(form);
    expect(auth.resetPassword).toHaveBeenCalledTimes(1);
  });

  it("marks the link invalid when reset fails or the probe throws", async () => {
    routerState.params = { token: "tok" };
    vi.mocked(auth.checkPasswordReset)
      .mockResolvedValueOnce({ valid: true })
      .mockResolvedValueOnce({ valid: false });
    vi.mocked(auth.resetPassword).mockRejectedValue(new Error("appError:generic"));
    renderPage(ResetPasswordRoute.options.component);

    await screen.findByText(en.auth.resetTitle);
    fireEvent.change(screen.getByLabelText(en.auth.resetPasswordLabel), {
      target: { value: "same" },
    });
    fireEvent.change(screen.getByLabelText(en.auth.resetRepeatLabel), {
      target: { value: "same" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.resetSubmit }));
    expect(await screen.findByText(en.auth.resetInvalidTitle)).toBeInTheDocument();

    vi.mocked(auth.checkPasswordReset).mockRejectedValueOnce(new Error("offline"));
    renderPage(ResetPasswordRoute.options.component);
    expect(await screen.findByText(en.auth.resetInvalidTitle)).toBeInTheDocument();
  });
});

describe("account sign out", () => {
  it("clears the cache and navigates to the auth page", async () => {
    renderPage(AccountRoute.options.component);
    fireEvent.click(await screen.findByRole("button", { name: en.account.signOut }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth", replace: true });
  });
});

describe("marketplace ratings and reviews", () => {
  const builtin = {
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "A quiz bot",
    features: [],
    commandCount: 3,
    visibility: "public" as const,
    status: "approved" as const,
    rating: 4.5,
    ratingCount: 2,
    created_at: "",
  };

  const details = {
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "A quiz bot",
    features: [],
    author: "",
    outline: { commands: [], init: [], standalone: [] },
  };

  it("shows the average rating on marketplace cards and a placeholder without reviews", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([
      builtin,
      { ...builtin, id: "builtin:faq", name: "FAQ", rating: 0, ratingCount: 0 },
    ]);

    renderPage(MarketplaceRoute.options.component);

    expect(await screen.findByText("4.5")).toBeInTheDocument();
    expect(screen.getByText(`· ${en.marketplace.reviewsCount(2)}`)).toBeInTheDocument();
    expect(screen.getByText(en.marketplace.noRatings)).toBeInTheDocument();
  });

  it("shows reviews and lets a signed-in user submit one", async () => {
    routerState.context = { user };
    routerState.params = { id: "builtin:quiz" };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(details);
    vi.mocked(templatesApi.listTemplateReviews).mockResolvedValue({
      average: 5,
      count: 1,
      reviews: [
        {
          authorName: "Ada",
          rating: 5,
          comment: "Great template",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          mine: false,
        },
      ],
    });
    vi.mocked(templatesApi.submitTemplateReview).mockResolvedValue({ ok: true });

    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText("Great template")).toBeInTheDocument();
    expect(screen.getByText("Ada")).toBeInTheDocument();

    const submit = screen.getByRole("button", { name: en.marketplace.submitReview });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "4 / 5" }));
    expect(submit).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText(en.marketplace.reviewCommentLabel), {
      target: { value: "Very useful" },
    });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(templatesApi.submitTemplateReview).toHaveBeenCalledWith({
        data: { templateId: "builtin:quiz", rating: 4, comment: "Very useful" },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.marketplace.reviewSaved);
  });

  it("prefills the user's own review and lets them delete it", async () => {
    routerState.context = { user };
    routerState.params = { id: "builtin:quiz" };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(details);
    vi.mocked(templatesApi.listTemplateReviews).mockResolvedValue({
      average: 3,
      count: 1,
      reviews: [
        {
          authorName: "",
          rating: 3,
          comment: "Mine",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          mine: true,
        },
      ],
    });
    vi.mocked(templatesApi.deleteTemplateReview).mockResolvedValue({ ok: true });

    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText("Mine")).toBeInTheDocument();
    expect(screen.getByText(en.marketplace.anonymousAuthor)).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: en.marketplace.updateReview }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(en.marketplace.reviewCommentLabel)).toHaveValue("Mine");

    fireEvent.click(screen.getByRole("button", { name: en.marketplace.deleteReview }));
    await waitFor(() =>
      expect(templatesApi.deleteTemplateReview).toHaveBeenCalledWith({
        data: { templateId: "builtin:quiz" },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.marketplace.reviewDeleted);
  });

  it("asks anonymous visitors to sign in before reviewing", async () => {
    routerState.context = { user: null };
    routerState.params = { id: "builtin:quiz" };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(details);

    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText(/Sign in to leave a review/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.marketplace.submitReview })).toBeNull();
  });
});
