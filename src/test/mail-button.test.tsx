import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/mail", () => ({
  listMails: vi.fn(),
  markMailRead: vi.fn(),
  deleteMail: vi.fn(),
  markAllMailsRead: vi.fn(),
  clearMails: vi.fn(),
}));

import { toast } from "sonner";
import { clearMails, deleteMail, listMails, markAllMailsRead, markMailRead } from "@/lib/mail";
import { LocaleProvider } from "@/lib/i18n";
import { MailButton } from "@/components/MailButton";

const mails = [
  {
    id: "m1",
    subject: "Bot stopped",
    body: "It went down",
    kind: "system",
    meta: null,
    read: false,
    created_at: "2026-01-02T10:00:00.000Z",
  },
  {
    id: "m2",
    subject: "Invite to bot",
    body: "Join please",
    kind: "invite",
    meta: { token: "tok en", botName: "My bot" },
    read: true,
    created_at: "not-a-date",
  },
];

function renderMailButton() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">
        <MailButton />
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

describe("MailButton", () => {
  beforeEach(() => {
    vi.mocked(listMails).mockResolvedValue(mails);
    vi.mocked(markMailRead).mockResolvedValue({ ok: true });
    vi.mocked(deleteMail).mockResolvedValue({ ok: true });
    vi.mocked(markAllMailsRead).mockResolvedValue({ ok: true });
    vi.mocked(clearMails).mockResolvedValue({ ok: true });
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("shows the unread badge and the inbox contents", async () => {
    renderMailButton();
    await waitFor(() => expect(screen.getByText("1")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));
    expect(screen.getByText("Bot stopped")).toBeInTheDocument();
    expect(screen.getByText("not-a-date")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /join/i })).toHaveAttribute("href", "/invite/tok%20en");
  });

  it("toggles read state and deletes a message", async () => {
    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark as read/i }));
    await waitFor(() => expect(markMailRead).toHaveBeenCalledTimes(1));
    expect(vi.mocked(markMailRead).mock.calls[0]![0]).toEqual({
      data: { id: "m1", read: true },
    });

    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    fireEvent.click(deleteButtons[0]!);
    await waitFor(() => expect(deleteMail).toHaveBeenCalledWith({ data: { id: "m1" } }));
  });

  it("marks all read and clears the inbox", async () => {
    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark all read/i }));
    await waitFor(() => expect(markAllMailsRead).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /^clear$/i }));
    await waitFor(() => expect(clearMails).toHaveBeenCalled());
  });

  it("reports failed read, delete, mark-all and clear actions", async () => {
    vi.mocked(markMailRead).mockRejectedValueOnce(new Error("read failed"));
    vi.mocked(deleteMail).mockRejectedValueOnce(new Error("delete failed"));
    vi.mocked(markAllMailsRead).mockRejectedValueOnce(new Error("mark all failed"));
    vi.mocked(clearMails).mockRejectedValueOnce(new Error("clear failed"));
    vi.mocked(toast.error).mockClear();

    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark as read/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getAllByRole("button", { name: /delete/i })[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole("button", { name: /mark all read/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(3));

    fireEvent.click(screen.getByRole("button", { name: /^clear$/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(4));
  });

  it("closes on Escape and on an outside pointer press", async () => {
    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    const toggle = screen.getByRole("button", { name: /inbox|mail/i });

    fireEvent.click(toggle);
    expect(screen.getByText("Bot stopped")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Bot stopped")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText("Bot stopped")).not.toBeInTheDocument();
  });

  it("shows the empty state when there are no mails", async () => {
    vi.mocked(listMails).mockResolvedValue([]);
    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));
    expect(screen.getByText("No messages yet")).toBeInTheDocument();
  });

  it("keeps the menu open for inside clicks, ignores other keys and handles bad invite metadata", async () => {
    vi.mocked(listMails).mockResolvedValue([
      ...mails,
      {
        id: "m3",
        subject: "Invite without token",
        body: "No token here",
        kind: "invite",
        meta: { token: 5 },
        read: false,
        created_at: "2026-01-03T10:00:00.000Z",
      },
      {
        id: "m4",
        subject: "Empty token",
        body: "Empty",
        kind: "invite",
        meta: { token: "" },
        read: true,
        created_at: "2026-01-03T10:00:00.000Z",
      },
    ] as never);
    renderMailButton();
    await waitFor(() => expect(listMails).toHaveBeenCalled());
    const toggle = screen.getByRole("button", { name: /inbox|mail/i });
    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: "Enter" });
    expect(screen.getByText("Bot stopped")).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByText("Bot stopped"));
    expect(screen.getByText("Bot stopped")).toBeInTheDocument();
  });

  it("caps the unread badge and respects a cancelled clear confirmation", async () => {
    vi.mocked(listMails).mockResolvedValue(
      Array.from({ length: 150 }, (_, i) => ({
        ...mails[0],
        id: `m${i}`,
        read: false,
      })) as never,
    );
    vi.spyOn(window, "confirm").mockReturnValue(false);
    vi.mocked(clearMails).mockClear();
    renderMailButton();
    await waitFor(() => expect(screen.getByText("99+")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /inbox|mail/i }));
    fireEvent.click(screen.getByRole("button", { name: /^clear$/i }));
    expect(clearMails).not.toHaveBeenCalled();
  });
});
