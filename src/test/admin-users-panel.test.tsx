import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/lib/admin", () => ({
  listAdminUsers: vi.fn(),
  getAdminUser: vi.fn(),
  setUserBan: vi.fn(),
  setUserBotQuota: vi.fn(),
}));

import { toast } from "sonner";
import { getAdminUser, listAdminUsers, setUserBan, setUserBotQuota } from "@/lib/admin";
import { AdminUsersPanel } from "@/components/AdminUsersPanel";
import { LocaleProvider } from "@/lib/i18n";
import { userAdminCopy } from "@/lib/i18n/user-admin-copy";
import {
  DEFAULT_BOT_QUOTA,
  DEFAULT_HOSTED_BOT_QUOTA,
  type AdminUser,
  type AdminUserDetail,
} from "@/lib/user-admin";

const en = userAdminCopy("en");
const ru = userAdminCopy("ru");

function user(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: "u1",
    email: "alice@example.com",
    displayName: "Alice",
    locale: "en",
    createdAt: "2026-01-02T10:00:00.000Z",
    isAdmin: false,
    isBanned: false,
    banReason: null,
    bannedAt: null,
    botQuota: null,
    ownedBots: 2,
    sharedBots: 1,
    hostedBots: 1,
    templates: 3,
    ...overrides,
  };
}

function detail(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    ...user(),
    bots: [
      {
        id: "b1",
        name: "Helper",
        platform: "telegram",
        isActive: true,
        createdAt: "2026-02-03T10:00:00.000Z",
        hostingStatus: "running",
        desiredRunning: true,
      },
      {
        id: "b2",
        name: "Draft",
        platform: "discord",
        isActive: true,
        createdAt: "2026-02-04T10:00:00.000Z",
        hostingStatus: null,
        desiredRunning: false,
      },
    ],
    ...overrides,
  };
}

function list(users: AdminUser[], total = users.length) {
  return {
    users,
    total,
    page: 0,
    pageSize: 25,
    defaultBotQuota: DEFAULT_BOT_QUOTA,
    maxHostedBots: DEFAULT_HOSTED_BOT_QUOTA,
  };
}

function wrap(ui: React.ReactNode, locale: "en" | "ru" = "en") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale={locale}>{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

function renderPanel(locale: "en" | "ru" = "en", currentUserId = "admin-1") {
  wrap(<AdminUsersPanel currentUserId={currentUserId} copy={userAdminCopy(locale)} />, locale);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listAdminUsers).mockResolvedValue(list([]));
  vi.mocked(getAdminUser).mockResolvedValue(null);
  vi.mocked(setUserBan).mockResolvedValue({ ok: true });
  vi.mocked(setUserBotQuota).mockResolvedValue({ ok: true, quota: null });
});

describe("AdminUsersPanel list", () => {
  it("shows the loading placeholder, then users with statuses and dates", async () => {
    let resolveList: (value: ReturnType<typeof list>) => void = () => {};
    vi.mocked(listAdminUsers).mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve;
      }) as ReturnType<typeof listAdminUsers>,
    );

    renderPanel();
    expect(screen.getByText(en.loading)).toBeInTheDocument();

    resolveList(
      list([
        user(),
        user({
          id: "u2",
          email: "bob@example.com",
          displayName: null,
          isAdmin: true,
          createdAt: "not-a-date",
        }),
        user({
          id: "u3",
          email: "eve@example.com",
          displayName: "Eve",
          isBanned: true,
          botQuota: 0,
        }),
      ]),
    );

    expect(await screen.findByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    // An unparseable date falls back to the stored value.
    expect(screen.getByText("not-a-date")).toBeInTheDocument();
    expect(screen.getByText(en.statusActive)).toBeInTheDocument();
    expect(screen.getByText(en.statusAdmin)).toBeInTheDocument();
    expect(screen.getByText(en.statusBanned)).toBeInTheDocument();
    expect(screen.getByText(`Users: 3`)).toBeInTheDocument();
    // An explicit zero quota is shown instead of the default.
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    expect(screen.getAllByText(String(DEFAULT_BOT_QUOTA)).length).toBeGreaterThan(0);
  });

  it("distinguishes an empty directory from an empty search and clears the search", async () => {
    renderPanel();
    expect(await screen.findByText(en.empty)).toBeInTheDocument();

    const input = screen.getByPlaceholderText(en.searchPlaceholder);
    fireEvent.change(input, { target: { value: "nobody" } });
    expect(await screen.findByText(en.noMatches)).toBeInTheDocument();
    expect(listAdminUsers).toHaveBeenLastCalledWith({ data: { search: "nobody", page: 0 } });

    fireEvent.click(screen.getByRole("button", { name: en.close }));
    expect(input).toHaveValue("");
    expect(await screen.findByText(en.empty)).toBeInTheDocument();
  });

  it("pages forward and backward and disables the edges", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()], 60));
    renderPanel();
    await screen.findByText("alice@example.com");

    const previous = screen.getByRole("button", { name: en.previous });
    const next = screen.getByRole("button", { name: en.next });
    expect(previous).toBeDisabled();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();

    fireEvent.click(next);
    await waitFor(() =>
      expect(listAdminUsers).toHaveBeenLastCalledWith({ data: { search: "", page: 1 } }),
    );
    expect(await screen.findByText("Page 2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.previous })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: en.next }));
    await waitFor(() =>
      expect(listAdminUsers).toHaveBeenLastCalledWith({ data: { search: "", page: 2 } }),
    );
    expect(await screen.findByText("Page 3 of 3")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: en.next })).toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: en.previous }));
    await waitFor(() =>
      expect(listAdminUsers).toHaveBeenLastCalledWith({ data: { search: "", page: 1 } }),
    );
  });

  it("renders the Russian copy and Russian dates", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    renderPanel("ru", "admin-1");

    expect(await screen.findByText(ru.title)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(ru.searchPlaceholder)).toBeInTheDocument();
    const created = new Date("2026-01-02T10:00:00.000Z").toLocaleDateString("ru-RU", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    expect(await screen.findByText(created.replace(/[\u00a0\u202f]/g, " "))).toBeInTheDocument();
  });
});

describe("AdminUsersPanel detail", () => {
  it("opens a user, lists bots and falls back for unhosted bots", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(getAdminUser).mockResolvedValue(detail({ botQuota: 42 }));

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));

    expect(await screen.findByText(en.detailHint)).toBeInTheDocument();
    expect(getAdminUser).toHaveBeenCalledWith({ data: { id: "u1" } });
    expect(screen.getByText("Helper")).toBeInTheDocument();
    expect(screen.getByText("running")).toBeInTheDocument();
    expect(screen.getByText(en.notHosted)).toBeInTheDocument();
    expect(screen.getByText(en.ownedBots(2))).toBeInTheDocument();
    expect(screen.getByText(en.sharedBots(1))).toBeInTheDocument();
    expect(screen.getByText(en.templates(3))).toBeInTheDocument();
    expect(screen.getByText(en.quotaNow(42))).toBeInTheDocument();
    expect(screen.getByRole("spinbutton")).toHaveValue(42);

    // The toggle button closes the detail again.
    fireEvent.click(screen.getByRole("button", { name: en.close }));
    await waitFor(() => expect(screen.queryByText(en.detailHint)).not.toBeInTheDocument());
  });

  it("shows the loading and empty states of the detail query", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    let resolveDetail: (value: AdminUserDetail | null) => void = () => {};
    vi.mocked(getAdminUser).mockReturnValue(
      new Promise((resolve) => {
        resolveDetail = resolve;
      }) as ReturnType<typeof getAdminUser>,
    );

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    expect(await screen.findByText(en.loading)).toBeInTheDocument();

    resolveDetail(null);
    expect(await screen.findByText(en.noMatches)).toBeInTheDocument();
  });

  it("shows the no-bots state and the effective default quota", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(getAdminUser).mockResolvedValue(detail({ bots: [], displayName: null }));

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));

    expect(await screen.findByText(en.noBots)).toBeInTheDocument();
    expect(screen.getAllByText("alice@example.com").length).toBeGreaterThan(1);
    expect(screen.getByText(en.quotaNow(DEFAULT_BOT_QUOTA))).toBeInTheDocument();
    expect(screen.getByRole("spinbutton")).toHaveValue(null);
  });

  it("protects administrator accounts from bans", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user({ isAdmin: true })]));
    vi.mocked(getAdminUser).mockResolvedValue(detail({ isAdmin: true }));

    renderPanel("en", "another-admin");
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    expect(await screen.findByText(en.adminProtected)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.banAction })).not.toBeInTheDocument();
  });

  it("protects the current account from bans", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(getAdminUser).mockResolvedValue(detail());

    renderPanel("en", "u1");
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    expect(await screen.findByText(en.self)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.banAction })).not.toBeInTheDocument();
  });

  it("deletes an account, closes its detail panel and reports the result", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(getAdminUser).mockResolvedValue(detail());

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    await screen.findByText(en.detailHint);
    fireEvent.click(screen.getByRole("button", { name: en.banAction }));

    await waitFor(() =>
      expect(setUserBan).toHaveBeenCalledWith({
        data: { id: "u1", banned: true, reason: null },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.bannedToast);
    await waitFor(() => expect(screen.queryByText(en.detailHint)).not.toBeInTheDocument());
  });

  it("reports failures when deleting an account", async () => {
    vi.mocked(getAdminUser).mockResolvedValue(detail());
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(setUserBan).mockRejectedValueOnce(new Error("denied"));

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    fireEvent.click(await screen.findByRole("button", { name: en.banAction }));

    await waitFor(() =>
      expect(setUserBan).toHaveBeenCalledWith({
        data: { id: "u1", banned: true, reason: null },
      }),
    );
    expect(toast.error).toHaveBeenCalled();
    expect(screen.getByText(en.detailHint)).toBeInTheDocument();
  });

  it("unbans a blocked account and shows its reason and date", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user({ isBanned: true })]));
    vi.mocked(getAdminUser).mockResolvedValue(
      detail({
        isBanned: true,
        banReason: "abuse",
        bannedAt: "2026-03-04T12:00:00.000Z",
      }),
    );

    renderPanel("ru");
    fireEvent.click(await screen.findByRole("button", { name: ru.open }));

    const bannedOn = new Date("2026-03-04T12:00:00.000Z").toLocaleDateString("ru-RU", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    expect(await screen.findByText("abuse")).toBeInTheDocument();
    expect(screen.getByText(ru.bannedAt(bannedOn))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: ru.unbanAction }));
    await waitFor(() =>
      expect(setUserBan).toHaveBeenCalledWith({ data: { id: "u1", banned: false, reason: null } }),
    );
    expect(toast.success).toHaveBeenCalledWith(ru.unbannedToast);
  });

  it("hides the ban reason and date when they are missing", async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user({ isBanned: true })]));
    vi.mocked(getAdminUser).mockResolvedValue(detail({ isBanned: true }));

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));

    expect(await screen.findByRole("button", { name: en.unbanAction })).toBeInTheDocument();
    expect(screen.queryByText(`${en.banReason}:`)).not.toBeInTheDocument();
  });
});

describe("AdminUsersPanel quota", () => {
  async function openDetail() {
    vi.mocked(listAdminUsers).mockResolvedValue(list([user()]));
    vi.mocked(getAdminUser).mockResolvedValue(detail());
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: en.open }));
    return screen.findByRole("spinbutton");
  }

  it("saves a valid quota", async () => {
    const input = await openDetail();
    fireEvent.change(input, { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: en.saveQuota }));

    await waitFor(() =>
      expect(setUserBotQuota).toHaveBeenCalledWith({ data: { id: "u1", quota: 42 } }),
    );
    expect(toast.success).toHaveBeenCalledWith(en.quotaSaved);
  });

  it("restores the default when the field is cleared", async () => {
    const input = await openDetail();
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: en.saveQuota }));

    await waitFor(() =>
      expect(setUserBotQuota).toHaveBeenCalledWith({ data: { id: "u1", quota: null } }),
    );
  });

  it.each([["-1"], ["1.5"], ["1001"]])(
    "rejects the invalid quota %s without calling the server",
    async (value) => {
      const input = await openDetail();
      fireEvent.change(input, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: en.saveQuota }));

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(setUserBotQuota).not.toHaveBeenCalled();
    },
  );

  it("reports a failed quota save", async () => {
    vi.mocked(setUserBotQuota).mockRejectedValueOnce(new Error("nope"));
    const input = await openDetail();
    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: en.saveQuota }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});
