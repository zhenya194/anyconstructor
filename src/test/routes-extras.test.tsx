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
  signIn: vi.fn(),
  signUp: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmEmailCode: vi.fn(),
  resendEmailCode: vi.fn(),
  signOut: vi.fn(),
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  signOutEverywhere: vi.fn(),
  updateDisplayName: vi.fn(),
  updateLocale: vi.fn(),
  getNotificationSettings: vi.fn(async () => ({ botDownEmail: true })),
  updateNotificationSettings: vi.fn(
    async (input: { data: { botDownEmail: boolean } }) => input.data,
  ),
  updatePassword: vi.fn(),
  deleteAccount: vi.fn(),
  exportAccountData: vi.fn(),
  requestEmailChange: vi.fn(),
  confirmEmailChange: vi.fn(),
  resendEmailChangeCode: vi.fn(),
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
import { Route as MarketplaceRoute } from "@/routes/marketplace";
import { Route as TemplateRoute } from "@/routes/templates.$id";
import { Route as AdminRoute } from "@/routes/_authenticated/admin";
import { Route as AuthRoute } from "@/routes/auth";
import { Route as TermsRoute } from "@/routes/terms";
import * as adminApi from "@/lib/admin";

import {
  getSessionUser,
  signIn,
  signUp,
  confirmEmailCode,
  resendEmailCode,
  requestPasswordReset,
} from "@/lib/auth";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow } from "@/lib/flow";
import { reviewCopy } from "@/lib/i18n/review-copy";
import { hostingCopy } from "@/lib/i18n/hosting-copy";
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

const template = (
  id: string,
  visibility: "private" | "public",
  status: "approved" | "pending" | "rejected",
) => ({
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
  vi.mocked(templatesApi.listTemplateReviews).mockResolvedValue({
    average: 0,
    count: 0,
    reviews: [],
  });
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

  it("edits a saved template's name, description and visibility", async () => {
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
    ] as never);
    vi.mocked(templatesApi.updateUserTemplate).mockResolvedValue(
      template("1", "public", "pending") as never,
    );
    renderPage(DashboardRoute.options.component);

    fireEvent.click(await screen.findByLabelText(en.dashboard.editTemplate));
    fireEvent.change(screen.getByLabelText(en.editor.templateName), {
      target: { value: "  Renamed  " },
    });
    fireEvent.change(screen.getByLabelText(en.editor.templateDescription), {
      target: { value: " New description " },
    });
    fireEvent.click(screen.getByRole("button", { name: en.editor.templatePublic }));
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));

    await waitFor(() =>
      expect(templatesApi.updateUserTemplate).toHaveBeenCalledWith({
        data: {
          id: "1",
          name: "Renamed",
          description: "New description",
          visibility: "public",
        },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.dashboard.templateUpdated);
  });

  it("cancels template editing and reports update errors", async () => {
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
    ] as never);
    vi.mocked(templatesApi.updateUserTemplate).mockRejectedValue(
      new Error("appError:templateNotFound") as never,
    );
    renderPage(DashboardRoute.options.component);

    fireEvent.click(await screen.findByLabelText(en.dashboard.editTemplate));
    fireEvent.change(screen.getByLabelText(en.editor.templateName), {
      target: { value: "Discarded" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameCancel }));
    expect(templatesApi.updateUserTemplate).not.toHaveBeenCalled();
    expect(screen.getByText("Template 1")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(en.dashboard.editTemplate));
    fireEvent.change(screen.getByLabelText(en.editor.templateName), {
      target: { value: "Broken" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.dashboard.renameSave }));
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
    const emptyState = screen.getByText(en.dashboard.noResults).closest("div")!;
    fireEvent.click(within(emptyState).getByRole("button", { name: en.dashboard.clearFilters }));
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });

  it("ignores a second create while the first bot is still being created", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([] as never);
    vi.mocked(bots.createBot).mockReturnValue(new Promise(() => {}) as never);
    renderPage(DashboardRoute.options.component);

    const nameInput = screen.getByPlaceholderText(en.dashboard.botNamePlaceholder);
    fireEvent.change(nameInput, { target: { value: "Alpha" } });
    const form = nameInput.closest("form")!;
    fireEvent.submit(form);
    await waitFor(() => expect(bots.createBot).toHaveBeenCalledTimes(1));
    fireEvent.submit(form);
    expect(bots.createBot).toHaveBeenCalledTimes(1);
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

  it("picks a template card and cancels a rename with the cancel button", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")] as never);
    renderPage(DashboardRoute.options.component);
    await screen.findByText("Alpha");

    const templateName = en.dashboard.templates.empty.name;
    const chip = screen.getAllByText(templateName)[0]!.closest("button")!;
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getAllByLabelText(en.dashboard.rename)[0]!);
    fireEvent.click(screen.getByLabelText(en.dashboard.renameCancel));
    expect(screen.queryByLabelText(en.dashboard.renameSave)).not.toBeInTheDocument();
  });

  it("ignores a blank rename submitted directly", async () => {
    vi.mocked(bots.listBots).mockResolvedValue([bot("b1", "Alpha")] as never);
    renderPage(DashboardRoute.options.component);
    await screen.findByText("Alpha");

    fireEvent.click(screen.getAllByLabelText(en.dashboard.rename)[0]!);
    const input = screen.getByLabelText(en.dashboard.rename);
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);
    expect(bots.renameBot).not.toHaveBeenCalled();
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

    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(bots.deleteBot).mockRejectedValueOnce(new Error("appError:forbidden") as never);
    fireEvent.click(screen.getAllByText(en.dashboard.delete)[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(3));
  });
});

describe("account page errors", () => {
  it("reports failures for name, password, locale and deletion", async () => {
    vi.mocked(auth.updateDisplayName).mockRejectedValue(
      new Error("appError:unauthorized") as never,
    );
    vi.mocked(auth.updatePassword).mockRejectedValue(new Error("appError:wrongPassword") as never);
    vi.mocked(auth.updateLocale).mockRejectedValue(new Error("appError:invalidLocale") as never);
    vi.mocked(auth.deleteAccount).mockRejectedValue(new Error("appError:wrongPassword") as never);

    renderPage(AccountRoute.options.component);

    fireEvent.change(screen.getByPlaceholderText(en.account.namePlaceholder), {
      target: { value: "Grace" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveName }));
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalled());

    // The email-change form has its own current-password field, so scope this to
    // the password form.
    const passwordForm = screen
      .getByPlaceholderText(en.account.newPasswordPlaceholder)
      .closest("form")!;
    fireEvent.change(
      within(passwordForm).getByPlaceholderText(en.account.currentPasswordPlaceholder),
      { target: { value: "old" } },
    );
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

describe("account email change errors", () => {
  it("reports failures while requesting, resending and confirming", async () => {
    vi.mocked(auth.requestEmailChange).mockRejectedValueOnce(
      new Error("appError:wrongPassword") as never,
    );
    renderPage(AccountRoute.options.component);

    const emailInput = screen.getByPlaceholderText(en.account.newEmailPlaceholder);
    const emailForm = emailInput.closest("form")!;
    fireEvent.change(emailInput, { target: { value: "new@example.com" } });
    fireEvent.change(
      within(emailForm).getByPlaceholderText(en.account.currentPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.click(within(emailForm).getByRole("button", { name: en.account.sendCode }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    vi.mocked(auth.requestEmailChange).mockResolvedValue({
      challengeId: "c1",
      email: "new@example.com",
      devCode: null,
    } as never);
    vi.mocked(auth.resendEmailChangeCode).mockRejectedValueOnce(
      new Error("appError:challengeExpired") as never,
    );
    vi.mocked(auth.confirmEmailChange).mockRejectedValueOnce(
      new Error("appError:invalidCode") as never,
    );

    fireEvent.click(within(emailForm).getByRole("button", { name: en.account.sendCode }));
    await screen.findByLabelText(en.account.emailCodeLabel);

    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText(en.account.emailCodeLabel), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.confirmEmailChange }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(3));
  });

  it("ignores a new email request while another account write is saving", async () => {
    vi.mocked(auth.updateDisplayName).mockReturnValue(new Promise(() => {}) as never);
    renderPage(AccountRoute.options.component);

    fireEvent.change(screen.getByPlaceholderText(en.account.namePlaceholder), {
      target: { value: "Grace" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveName }));
    await waitFor(() => expect(auth.updateDisplayName).toHaveBeenCalled());

    const emailInput = screen.getByPlaceholderText(en.account.newEmailPlaceholder);
    const emailForm = emailInput.closest("form")!;
    fireEvent.change(emailInput, { target: { value: "new@example.com" } });
    fireEvent.change(
      within(emailForm).getByPlaceholderText(en.account.currentPasswordPlaceholder),
      { target: { value: "secret" } },
    );
    fireEvent.submit(emailForm);
    expect(auth.requestEmailChange).not.toHaveBeenCalled();
  });

  it("ignores a confirmation while another account write is saving", async () => {
    vi.mocked(auth.requestEmailChange).mockResolvedValue({
      challengeId: "c1",
      email: "new@example.com",
      devCode: null,
    } as never);
    vi.mocked(auth.updateLocale).mockReturnValue(new Promise(() => {}) as never);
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

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "de" } });
    fireEvent.click(screen.getByRole("button", { name: en.account.saveLanguage }));
    await waitFor(() => expect(auth.updateLocale).toHaveBeenCalled());

    fireEvent.submit(emailForm);
    expect(auth.confirmEmailChange).not.toHaveBeenCalled();
  });
});

describe("account notification settings", () => {
  it("loads the crash email preference, saves changes and reports errors", async () => {
    vi.mocked(auth.getNotificationSettings).mockResolvedValueOnce({ botDownEmail: false });
    renderPage(AccountRoute.options.component);

    const checkbox = await screen.findByRole("checkbox");
    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox).toBeChecked());
    fireEvent.click(screen.getByRole("button", { name: en.account.saveNotifications }));
    await waitFor(() =>
      expect(auth.updateNotificationSettings).toHaveBeenCalledWith({
        data: { botDownEmail: true },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.account.notificationsSaved);

    vi.mocked(auth.updateNotificationSettings).mockRejectedValueOnce(
      new Error("appError:generic") as never,
    );
    fireEvent.click(screen.getByRole("button", { name: en.account.saveNotifications }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it("enables the form when loading the preference fails", async () => {
    vi.mocked(auth.getNotificationSettings).mockRejectedValueOnce(
      new Error("appError:generic") as never,
    );
    renderPage(AccountRoute.options.component);
    const checkbox = await screen.findByRole("checkbox");
    await waitFor(() => expect(checkbox).not.toBeDisabled());
    expect(checkbox).toBeChecked();
  });
});

describe("marketplace branches", () => {
  const builtin = {
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "A quiz bot",
    features: [],
    commandCount: 3,
    visibility: "public" as const,
    status: "approved" as const,
    created_at: "",
  };

  it("sends anonymous visitors to sign in instead of acting", async () => {
    routerState.context = { user: null };
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin] as never);
    renderPage(MarketplaceRoute.options.component);

    fireEvent.click(await screen.findByRole("button", { name: en.marketplace.useTemplate }));
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth" });
    fireEvent.click(screen.getByRole("button", { name: en.marketplace.saveTemplate }));
    expect(routerState.navigate).toHaveBeenCalledTimes(2);
  });

  it("filters by platform and category and handles loading/empty lists", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin] as never);
    const view = renderPage(MarketplaceRoute.options.component);
    expect(await screen.findByText(en.dashboard.templates.quiz.name)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Discord" }));
    const categories = screen.getByRole("group", { name: en.marketplace.categoryLabel });
    fireEvent.click(within(categories).getAllByRole("button")[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Telegram" }));
    view.unmount();

    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([] as never);
    renderPage(MarketplaceRoute.options.component);
    expect(await screen.findByText(en.marketplace.empty)).toBeInTheDocument();
  });

  it("sorts templates by rating and by newest first", async () => {
    const older = {
      ...builtin,
      id: "custom:old",
      name: "Older",
      rating: 4.8,
      ratingCount: 3,
      created_at: "2026-01-01T00:00:00.000Z",
    };
    const newer = {
      ...builtin,
      id: "custom:new",
      name: "Newer",
      rating: 2,
      ratingCount: 1,
      created_at: "2026-03-01T00:00:00.000Z",
    };
    const top = {
      ...builtin,
      id: "custom:top",
      name: "Top",
      rating: 4.8,
      ratingCount: 9,
      created_at: "2026-02-01T00:00:00.000Z",
    };
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([
      older,
      newer,
      top,
    ] as never);
    renderPage(MarketplaceRoute.options.component);
    expect(await screen.findByText("Older")).toBeInTheDocument();

    const names = () =>
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(names()).toEqual(["Older", "Newer", "Top"]);

    const sort = screen.getByRole("group", { name: en.marketplace.sortLabel });
    fireEvent.click(within(sort).getByRole("button", { name: en.marketplace.sortRating }));
    expect(names()).toEqual(["Top", "Older", "Newer"]);

    fireEvent.click(within(sort).getByRole("button", { name: en.marketplace.sortNewest }));
    expect(names()).toEqual(["Newer", "Top", "Older"]);

    fireEvent.click(within(sort).getByRole("button", { name: en.marketplace.sortDefault }));
    expect(names()).toEqual(["Older", "Newer", "Top"]);
  });

  it("creates a bot from the dialog and reports creation errors", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin] as never);
    vi.mocked(bots.createBotFromPublicTemplate).mockResolvedValue({ id: "b9" } as never);
    renderPage(MarketplaceRoute.options.component);

    fireEvent.click(await screen.findByRole("button", { name: en.marketplace.useTemplate }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Discord" }));
    fireEvent.change(within(dialog).getByPlaceholderText(en.dashboard.botNamePlaceholder), {
      target: { value: "My bot" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: en.marketplace.create }));
    await waitFor(() => expect(bots.createBotFromPublicTemplate).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/bots/$id", params: { id: "b9" } });

    vi.mocked(bots.createBotFromPublicTemplate).mockRejectedValue(
      new Error("appError:templateNotFound") as never,
    );
    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog2 = await screen.findByRole("dialog");
    fireEvent.click(within(dialog2).getByRole("button", { name: "Telegram" }));
    fireEvent.change(within(dialog2).getByPlaceholderText(en.dashboard.botNamePlaceholder), {
      target: { value: "My bot" },
    });
    fireEvent.click(within(dialog2).getByRole("button", { name: en.marketplace.create }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    // Dismissing the dialog resets the draft for the next open.
    fireEvent.keyDown(dialog2, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("reports save errors", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([builtin] as never);
    vi.mocked(templatesApi.saveMarketplaceTemplate).mockRejectedValue(
      new Error("appError:templateLimitReached") as never,
    );
    renderPage(MarketplaceRoute.options.component);

    fireEvent.click(await screen.findByRole("button", { name: en.marketplace.saveTemplate }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});

describe("template detail branches", () => {
  const details = (overrides: Record<string, unknown> = {}) => ({
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "",
    features: [],
    outline: { commands: [], init: [], standalone: [] },
    ...overrides,
  });

  it("renders empty sections and sends anonymous users to sign in", async () => {
    routerState.params = { id: "custom:empty" };
    routerState.context = { user: null };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(
      details({ id: "custom:empty", name: "Empty" }) as never,
    );
    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText(en.marketplace.noDescription)).toBeInTheDocument();
    expect(screen.getAllByText(en.marketplace.noBlocks).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/auth" });
  });

  it("shows the author of a public template", async () => {
    routerState.params = { id: "custom:authored" };
    routerState.context = { user: null };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(
      details({ id: "custom:authored", name: "Authored", author: "Alice" }) as never,
    );
    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText(en.marketplace.authorBy("Alice"))).toBeInTheDocument();
  });

  it("hides the author line when a template has no author", async () => {
    routerState.params = { id: "builtin:quiz" };
    routerState.context = { user: null };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(details() as never);
    renderPage(TemplateRoute.options.component);

    expect(
      await screen.findByRole("button", { name: en.marketplace.useTemplate }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^by /)).not.toBeInTheDocument();
  });

  it("creates a bot from a template and reports failures", async () => {
    routerState.params = { id: "custom:1" };
    routerState.context = { user };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue(
      details({
        id: "custom:1",
        name: "Custom flow",
        description: "Desc",
        features: ["One"],
        outline: {
          commands: [{ trigger: "message", name: "hello", description: "Greets", blocks: [] }],
          init: ["admin"],
          standalone: ["message"],
        },
      }) as never,
    );
    vi.mocked(bots.createBotFromPublicTemplate).mockResolvedValue({ id: "b10" } as never);
    renderPage(TemplateRoute.options.component);

    expect(await screen.findByText("Custom flow")).toBeInTheDocument();
    expect(screen.getByText("Greets")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Discord" }));
    fireEvent.click(within(dialog).getByRole("button", { name: en.marketplace.create }));
    await waitFor(() => expect(bots.createBotFromPublicTemplate).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/bots/$id", params: { id: "b10" } });

    vi.mocked(bots.createBotFromPublicTemplate).mockRejectedValue(
      new Error("appError:templateNotFound") as never,
    );
    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog2 = await screen.findByRole("dialog");
    fireEvent.click(within(dialog2).getByRole("button", { name: "Telegram" }));
    fireEvent.click(within(dialog2).getByRole("button", { name: en.marketplace.create }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    fireEvent.keyDown(dialog2, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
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
    vi.mocked(auth.signOutEverywhere).mockRejectedValue(
      new Error("appError:unauthorized") as never,
    );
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

const settingsFixture = {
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
};

const reviewFixture = {
  id: "custom:9",
  name: "Review flow",
  description: "",
  features: [],
  commands: [],
  commandCount: 0,
  platform: "telegram" as const,
  status: "pending" as const,
  authorEmail: "author@example.com",
};

describe("admin extra states", () => {
  it("renders rejected reviews, missing health data and empty monitoring lists", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: settingsFixture,
      hostings: [
        {
          botId: "b1",
          botName: "Alpha",
          userEmail: "user@example.com",
          status: "stopped",
          pid: null,
          mode: "process",
          restarts: 0,
          restartAttempts: 0,
          healthOk: null,
          healthCheckedAt: null,
          healthError: null,
          lastError: null,
          startedAt: null,
          logRows: 0,
        },
        {
          botId: "b2",
          botName: "Beta",
          userEmail: "user@example.com",
          status: "failed",
          pid: null,
          mode: "process",
          restarts: 2,
          restartAttempts: 0,
          healthOk: false,
          healthCheckedAt: null,
          healthError: "timeout",
          lastError: null,
          startedAt: null,
          logRows: 4,
        },
      ],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([
      { ...reviewFixture, id: "custom:3", name: "Rejected flow", status: "rejected" },
      { ...reviewFixture, id: "custom:4", name: "Approved flow", status: "approved" },
    ] as never);

    renderPage(AdminRoute.options.component);

    expect(await screen.findByText("Rejected flow")).toBeInTheDocument();
    expect(screen.getByText("timeout")).toBeInTheDocument();
    expect(screen.getByText(hostingCopy("en").admin.noAlerts)).toBeInTheDocument();
    expect(screen.getByText(reviewCopy("en").admin.empty)).toBeInTheDocument();
  });

  it("reports empty monitoring data and rejects templates", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: settingsFixture,
      hostings: [],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([reviewFixture] as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([
      { ...reviewFixture, features: ["Fast replies"] },
    ] as never);
    vi.mocked(adminApi.reviewTemplate).mockResolvedValue({ ok: true, status: "rejected" } as never);

    renderPage(AdminRoute.options.component);

    expect(await screen.findAllByText(hostingCopy("en").admin.noAlerts)).toHaveLength(1);
    expect(screen.getByText("Fast replies")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: reviewCopy("en").admin.reject }));
    await waitFor(() =>
      expect(adminApi.reviewTemplate).toHaveBeenCalledWith({
        data: { id: "custom:9", decision: "reject" },
      }),
    );

    vi.mocked(adminApi.reviewTemplate).mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: reviewCopy("en").admin.approve }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.errors.generic));
  });

  it("saves settings and reports failures", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: settingsFixture,
      hostings: [],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([] as never);
    vi.mocked(adminApi.saveHostingSettings).mockRejectedValue(new Error("boom") as never);

    renderPage(AdminRoute.options.component);

    const numbers = await screen.findAllByRole("spinbutton");
    fireEvent.change(numbers[0]!, { target: { value: "256" } });
    fireEvent.click(screen.getByRole("button", { name: hostingCopy("en").admin.save }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    vi.mocked(adminApi.saveHostingSettings).mockResolvedValue({ ok: true } as never);
    fireEvent.click(screen.getByRole("button", { name: hostingCopy("en").admin.save }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("picks the AI provider and lists free OpenRouter models first", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: { ...settingsFixture, ai: { provider: "openrouter", model: "" } },
      hostings: [],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([] as never);
    vi.mocked(adminApi.saveHostingSettings).mockResolvedValue({ ok: true } as never);

    renderPage(AdminRoute.options.component);

    const [providerSelect, modelSelect] = await screen.findAllByRole("combobox");
    expect(providerSelect).toHaveValue("openrouter");

    // The provider-default option comes first, then free models, then paid ones.
    const options = within(modelSelect!).getAllByRole("option").slice(1);
    const freeIndex = options.findIndex((option) => option.textContent?.includes("Free"));
    const paidIndex = options.findIndex((option) => option.textContent?.includes("Paid"));
    expect(freeIndex).toBe(0);
    expect(paidIndex).toBeGreaterThan(freeIndex);

    fireEvent.change(providerSelect!, { target: { value: "claude" } });
    expect(modelSelect).toHaveValue("");
    expect(within(modelSelect!).queryByText(/DeepSeek/)).toBeNull();
    expect(screen.getByText(/Claude Sonnet 4\.5/)).toBeInTheDocument();
    expect(screen.getByText("ANTHROPIC_API_KEY")).toBeInTheDocument();

    fireEvent.change(modelSelect!, { target: { value: "claude-opus-4-1" } });
    fireEvent.click(screen.getByRole("button", { name: hostingCopy("en").admin.save }));
    await waitFor(() =>
      expect(adminApi.saveHostingSettings).toHaveBeenCalledWith({
        data: { ...settingsFixture, ai: { provider: "claude", model: "claude-opus-4-1" } },
      }),
    );
  });

  it("lists marketplace reviews and lets the administrator delete one", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: settingsFixture,
      hostings: [],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([] as never);
    vi.mocked(adminApi.listReviewComments).mockResolvedValue([
      {
        id: "r1",
        templateId: "custom:9",
        templateName: "Review flow",
        authorEmail: "author@example.com",
        authorName: "Ada",
        rating: 4,
        comment: "Very useful",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-02",
      },
      {
        id: "r2",
        templateId: "builtin:quiz",
        templateName: null,
        authorEmail: "bob@example.com",
        authorName: "",
        rating: 2,
        comment: "",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-03",
      },
    ] as never);

    renderPage(AdminRoute.options.component);

    expect(await screen.findByText("Very useful")).toBeInTheDocument();
    expect(screen.getByText(/builtin:quiz/)).toBeInTheDocument();

    fireEvent.click(
      screen.getAllByRole("button", { name: reviewCopy("en").admin.reviewDelete })[0]!,
    );
    await waitFor(() =>
      expect(adminApi.deleteReviewComment).toHaveBeenCalledWith({ data: { id: "r1" } }),
    );

    vi.mocked(adminApi.deleteReviewComment).mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(
      screen.getAllByRole("button", { name: reviewCopy("en").admin.reviewDelete })[0]!,
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.errors.generic));
  });

  it("redirects non-admins in beforeLoad", () => {
    expect(() =>
      (AdminRoute.options.beforeLoad as (ctx: unknown) => unknown)({
        context: { user: { ...user, is_admin: false } },
      }),
    ).toThrow();
  });
});

describe("auth extra branches", () => {
  it("redirects an existing session and ignores a failed probe", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, locale: "ru" } as never);
    const view = renderPage(AuthRoute.options.component);
    await waitFor(() =>
      expect(routerState.navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true }),
    );
    view.unmount();

    vi.mocked(getSessionUser).mockRejectedValue(new Error("offline") as never);
    renderPage(AuthRoute.options.component);
    expect(await screen.findByText(en.auth.signIn)).toBeInTheDocument();
  });

  it("signs in, verifies the code and resends it", async () => {
    vi.mocked(signIn).mockResolvedValue({
      challengeId: "c1",
      email: "user@example.com",
      devCode: "123456",
    } as never);
    vi.mocked(confirmEmailCode).mockResolvedValue({ ...user, locale: "en" } as never);
    vi.mocked(resendEmailCode).mockResolvedValue({ devCode: "654321" } as never);

    renderPage(AuthRoute.options.component);
    await screen.findByText(en.auth.signIn);
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    await waitFor(() => expect(signIn).toHaveBeenCalled());

    const codeInput = await screen.findByLabelText(en.auth.verifyCodeLabel);
    fireEvent.change(codeInput, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: en.auth.verifyBtn }));
    await waitFor(() => expect(confirmEmailCode).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true });

    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    await waitFor(() => expect(resendEmailCode).toHaveBeenCalled());
    expect(await screen.findByText(en.auth.devCodeNote("654321"))).toBeInTheDocument();
  });

  it("does not call signUp when the consent checkbox is unchecked", async () => {
    renderPage(AuthRoute.options.component);
    fireEvent.click(await screen.findByRole("button", { name: en.auth.signUpBtn }));
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    const form = screen.getByPlaceholderText("Email").closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(signUp).not.toHaveBeenCalled();
  });

  it("signs up with consent and shows reset links", async () => {
    vi.mocked(signUp).mockResolvedValue({
      challengeId: "c2",
      email: "new@example.com",
      devCode: null,
    } as never);
    vi.mocked(requestPasswordReset).mockResolvedValue({ token: "tok-1" } as never);

    renderPage(AuthRoute.options.component);
    fireEvent.click(await screen.findByRole("button", { name: en.auth.signUpBtn }));
    fireEvent.change(screen.getByPlaceholderText(en.auth.namePlaceholder), {
      target: { value: "New user" },
    });
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: en.auth.signUpBtn }));
    await waitFor(() => expect(signUp).toHaveBeenCalled());
    expect(await screen.findByLabelText(en.auth.verifyCodeLabel)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.auth.changeEmail }));
    fireEvent.click(screen.getByRole("button", { name: en.auth.forgotPassword }));
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.sendResetLink }));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalled());
    expect(await screen.findByText(en.auth.openResetLink)).toBeInTheDocument();
  });

  it("reports sign-in, verification and reset failures", async () => {
    vi.mocked(signIn).mockRejectedValue(new Error("appError:invalidCredentials") as never);
    renderPage(AuthRoute.options.component);
    await screen.findByText(en.auth.signIn);
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    vi.mocked(signIn).mockResolvedValue({
      challengeId: "c3",
      email: "user@example.com",
      devCode: null,
    } as never);
    vi.mocked(confirmEmailCode).mockRejectedValue(new Error("appError:codeInvalid") as never);
    vi.mocked(resendEmailCode).mockRejectedValue(new Error("appError:codeExpired") as never);
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    const codeInput = await screen.findByLabelText(en.auth.verifyCodeLabel);
    fireEvent.change(codeInput, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: en.auth.verifyBtn }));
    await waitFor(() => expect(confirmEmailCode).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    await waitFor(() => expect(resendEmailCode).toHaveBeenCalled());

    vi.mocked(requestPasswordReset).mockRejectedValue(new Error("appError:rateLimited") as never);
    fireEvent.click(screen.getByRole("button", { name: en.auth.changeEmail }));
    fireEvent.click(screen.getByRole("button", { name: en.auth.forgotPassword }));
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.sendResetLink }));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalled());
  });
});

describe("admin settings fields", () => {
  it("edits every hosting setting before saving", async () => {
    vi.mocked(adminApi.getHostingAdminData).mockResolvedValue({
      settings: settingsFixture,
      hostings: [],
      alerts: [],
    } as never);
    vi.mocked(adminApi.listTemplateReviews).mockResolvedValue([] as never);
    vi.mocked(adminApi.saveHostingSettings).mockResolvedValue({ ok: true } as never);

    renderPage(AdminRoute.options.component);
    const numbers = await screen.findAllByRole("spinbutton");
    for (const [i, input] of numbers.entries()) {
      fireEvent.change(input, { target: { value: String(10 + i) } });
    }
    const python = screen.getByPlaceholderText("python3");
    fireEvent.change(python, { target: { value: "/usr/bin/python3" } });
    fireEvent.click(screen.getByRole("checkbox"));

    fireEvent.click(screen.getByRole("button", { name: hostingCopy("en").admin.save }));
    await waitFor(() => expect(adminApi.saveHostingSettings).toHaveBeenCalled());
    expect(vi.mocked(adminApi.saveHostingSettings).mock.calls[0]![0]).toMatchObject({
      data: {
        pythonPath: "/usr/bin/python3",
        hosting: { telegramMemoryMb: 10, webhookEnabled: false },
      },
    });
  });
});

describe("route metadata and guards", () => {
  it("exposes head metadata for admin and marketplace pages", () => {
    for (const route of [AdminRoute, MarketplaceRoute, TemplateRoute, AuthRoute]) {
      const head = (route.options.head as () => { meta: { title?: string }[] })();
      expect(head.meta[0]?.title).toBeTruthy();
    }
  });

  it("falls back to an anonymous visitor when the session probe fails", async () => {
    vi.mocked(auth.getSessionUser).mockRejectedValue(new Error("offline") as never);
    const result = await (TermsRoute.options.beforeLoad as () => Promise<{ user: unknown }>)();
    expect(result).toEqual({ user: null });
  });

  it("resolves the optional user in public-route guards", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ ...user } as never);
    const result = await (
      MarketplaceRoute.options.beforeLoad as () => Promise<{ user: unknown }>
    )();
    expect(result.user).toMatchObject({ id: "u1" });
  });
});

describe("marketplace and template dialog resets", () => {
  it("clears the marketplace search and closes the create dialog with Escape", async () => {
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([] as never);
    const { container } = renderPage(MarketplaceRoute.options.component);
    await screen.findByText(en.marketplace.title);

    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(input.value).toBe("zzz");
    fireEvent.click(input.parentElement!.querySelector("button")!);
    expect(input.value).toBe("");

    const createButton = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes(en.marketplace.create));
    if (createButton) {
      fireEvent.click(createButton);
      const dialog = await screen.findByRole("dialog");
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  });

  it("resets the template create dialog on cancel", async () => {
    routerState.params = { id: "custom:t1" };
    routerState.context = { user };
    vi.mocked(templatesApi.getPublicTemplateDetails).mockResolvedValue({
      id: "custom:t1",
      name: "Custom template",
      platform: "telegram",
      description: "",
      features: [],
      outline: { commands: [], init: [], standalone: [] },
    } as never);
    renderPage(TemplateRoute.options.component);
    await screen.findByText("Custom template");

    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog = await screen.findByRole("dialog");
    const name = within(dialog).getByRole("textbox");
    fireEvent.change(name, { target: { value: "My bot" } });
    fireEvent.click(within(dialog).getByRole("button", { name: en.editor.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("marketplace remaining branches", () => {
  it("renders custom templates, filters with no results and handles a failed query", async () => {
    routerState.context = { user };
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([
      {
        id: "custom:t1",
        name: "My custom template",
        platform: "telegram",
        description: "Custom description",
        features: ["Fast"],
        commandCount: 1,
        visibility: "public",
        status: "approved",
        created_at: "",
      },
    ] as never);
    const view = renderPage(MarketplaceRoute.options.component);
    expect(await screen.findByText("My custom template")).toBeInTheDocument();
    expect(screen.getByText("Custom description")).toBeInTheDocument();
    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "zzz-no-match" } });
    expect(await screen.findByText(en.marketplace.noResults)).toBeInTheDocument();
    view.unmount();

    vi.mocked(templatesApi.listMarketplaceTemplates).mockRejectedValue(new Error("boom") as never);
    renderPage(MarketplaceRoute.options.component);
    expect(await screen.findByText(en.marketplace.empty)).toBeInTheDocument();
  });

  it("disables pending save buttons and shows the creating label", async () => {
    routerState.context = { user };
    vi.mocked(templatesApi.listMarketplaceTemplates).mockResolvedValue([
      { ...builtinFixture(), id: "custom:t1", name: "Custom" },
    ] as never);
    let finishSave: (v: unknown) => void = () => {};
    vi.mocked(templatesApi.saveMarketplaceTemplate).mockReturnValue(
      new Promise((resolve) => {
        finishSave = resolve;
      }) as never,
    );
    let finishCreate: (v: unknown) => void = () => {};
    vi.mocked(bots.createBotFromPublicTemplate).mockReturnValue(
      new Promise((resolve) => {
        finishCreate = resolve;
      }) as never,
    );
    renderPage(MarketplaceRoute.options.component);
    const save = await screen.findByRole("button", { name: en.marketplace.saveTemplate });
    fireEvent.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    finishSave("ok");

    fireEvent.click(screen.getByRole("button", { name: en.marketplace.useTemplate }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Telegram" }));
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Pending bot" } });
    fireEvent.click(within(dialog).getByRole("button", { name: en.marketplace.create }));
    expect(await within(dialog).findByText(en.marketplace.creating)).toBeInTheDocument();
    finishCreate({ id: "b1" });
  });
});

function builtinFixture() {
  return {
    id: "builtin:quiz",
    name: "Quiz",
    platform: "telegram",
    description: "A quiz bot",
    features: [],
    commandCount: 3,
    visibility: "public" as const,
    status: "approved" as const,
    created_at: "",
  };
}

describe("dashboard remaining branches", () => {
  it("resets the selected template when it is deleted, ignores blank submits and falls back to email", async () => {
    routerState.context = { user: { ...user, display_name: "" } };
    vi.mocked(templatesApi.listUserTemplates).mockResolvedValue([
      template("1", "private", "approved"),
      template("2", "public", "pending"),
    ] as never);
    vi.mocked(bots.listBots).mockResolvedValue([
      { ...bot("b1", "Alpha"), role: undefined },
    ] as never);
    vi.mocked(templatesApi.deleteUserTemplate).mockResolvedValue({ ok: true } as never);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage(DashboardRoute.options.component);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.getAllByText("user@example.com").length).toBeGreaterThan(0);

    const nameInput = screen.getByPlaceholderText(en.dashboard.botNamePlaceholder);
    fireEvent.submit(nameInput.closest("form")!);
    expect(bots.createBot).not.toHaveBeenCalled();

    const toggle = screen.getByText(en.dashboard.myTemplates).closest("button")!;
    fireEvent.click(toggle);
    const card = screen.getByText("Template 2").closest("button")!;
    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-pressed", "true");
    const deleteButtons = screen.getAllByLabelText(en.dashboard.deleteTemplate);
    fireEvent.click(deleteButtons[1]!);
    await waitFor(() =>
      expect(templatesApi.deleteUserTemplate).toHaveBeenCalledWith({ data: { id: "2" } }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(en.dashboard.templateDeleted));
    const emptyName = en.dashboard.templates.empty.name;
    await waitFor(() =>
      expect(screen.getAllByText(emptyName)[0]!.closest("button")).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );

    vi.mocked(window.confirm).mockReturnValue(false);
    fireEvent.click(screen.getAllByText(en.dashboard.delete)[0]!);
    expect(bots.deleteBot).not.toHaveBeenCalled();
  });
});

describe("auth remaining branches", () => {
  it("handles a session without a locale, signup verification and a busy resend", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, locale: null } as never);
    const first = renderPage(AuthRoute.options.component);
    await waitFor(() =>
      expect(routerState.navigate).toHaveBeenCalledWith({ to: "/dashboard", replace: true }),
    );
    first.unmount();

    vi.mocked(getSessionUser).mockResolvedValue(null as never);
    vi.mocked(signUp).mockResolvedValue({
      challengeId: "c2",
      email: "new@example.com",
      devCode: null,
    } as never);
    vi.mocked(confirmEmailCode).mockResolvedValue({ ...user, locale: null } as never);
    renderPage(AuthRoute.options.component);
    fireEvent.click(await screen.findByRole("button", { name: en.auth.signUpBtn }));
    fireEvent.change(screen.getByPlaceholderText(en.auth.namePlaceholder), {
      target: { value: "New user" },
    });
    fireEvent.change(screen.getByPlaceholderText("Email"), {
      target: { value: "new@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: en.auth.signUpBtn }));
    const codeInput = await screen.findByLabelText(en.auth.verifyCodeLabel);
    fireEvent.change(codeInput, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: en.auth.verifyBtn }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(en.auth.accountCreated));
  });

  it("ignores a second resend while the first is pending and renders a locale without a consent lead", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null as never);
    vi.mocked(signIn).mockResolvedValue({
      challengeId: "c1",
      email: "user@example.com",
      devCode: null,
    } as never);
    let finishResend: (v: unknown) => void = () => {};
    vi.mocked(resendEmailCode).mockReturnValue(
      new Promise((resolve) => {
        finishResend = resolve;
      }) as never,
    );
    const view = renderPage(AuthRoute.options.component);
    fireEvent.change(await screen.findByPlaceholderText("Email"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText(en.auth.passwordPlaceholder), {
      target: { value: "secret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: en.auth.signInBtn }));
    await screen.findByLabelText(en.auth.verifyCodeLabel);
    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    fireEvent.click(screen.getByRole("button", { name: en.auth.resendCode }));
    expect(resendEmailCode).toHaveBeenCalledTimes(1);
    finishResend({ devCode: null });
    view.unmount();

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const Editor = AuthRoute.options.component!;
    render(
      <QueryClientProvider client={qc}>
        <LocaleProvider initialLocale="ja">
          <Editor />
        </LocaleProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /アカウントを作成/ }));
    expect(screen.getByText(/に同意します/)).toBeInTheDocument();
  });
});
