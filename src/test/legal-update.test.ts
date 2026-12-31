import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db.server", () => ({
  getAppSetting: vi.fn(),
  saveAppSetting: vi.fn(),
  listAllUsers: vi.fn(),
  createMail: vi.fn(),
}));

vi.mock("@/lib/server-locale.server", () => ({
  // The startup job must use the stored locale only, never the request header.
  storedContentLocale: (locale: string | null) => locale ?? "en",
}));

vi.mock("@/lib/i18n/server-mail", () => ({
  mailStrings: (locale: string) => ({
    legalUpdatedSubject: `subject:${locale}`,
    legalUpdatedBody: `body:${locale}`,
  }),
}));

vi.mock("@/lib/email.server", () => ({
  sendEmail: vi.fn(async () => true),
}));

vi.mock("@/lib/legal", () => ({ LEGAL_VERSION: "v2" }));

import * as db from "@/lib/db.server";
import { sendEmail } from "@/lib/email.server";
import { notifyLegalUpdate } from "@/lib/legal-update.server";

const users = [
  { id: "u1", email: "a@example.com", locale: "ru" },
  { id: "u2", email: "b@example.com", locale: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.getAppSetting).mockReturnValue(null as never);
  vi.mocked(db.listAllUsers).mockReturnValue(users as never);
  vi.mocked(sendEmail).mockResolvedValue(true as never);
});

describe("legal update notices", () => {
  it("stores the baseline silently on the first run", async () => {
    await notifyLegalUpdate();
    expect(db.saveAppSetting).toHaveBeenCalledWith("legal_version", "v2", expect.any(String));
    expect(db.createMail).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does nothing when the shipped version was already announced", async () => {
    vi.mocked(db.getAppSetting).mockReturnValue("v2" as never);
    await notifyLegalUpdate();
    expect(db.saveAppSetting).not.toHaveBeenCalled();
    expect(db.listAllUsers).not.toHaveBeenCalled();
  });

  it("notifies every account in-app and by email when the version changes", async () => {
    vi.mocked(db.getAppSetting).mockReturnValue("v1" as never);
    await notifyLegalUpdate();
    expect(db.saveAppSetting).toHaveBeenCalledWith("legal_version", "v2", expect.any(String));
    expect(db.createMail).toHaveBeenCalledWith("u1", "subject:ru", "body:ru", "legal");
    expect(db.createMail).toHaveBeenCalledWith("u2", "subject:en", "body:en", "legal");
    expect(sendEmail).toHaveBeenCalledWith({
      to: "a@example.com",
      subject: "subject:ru",
      text: "body:ru",
    });
    expect(sendEmail).toHaveBeenCalledWith({
      to: "b@example.com",
      subject: "subject:en",
      text: "body:en",
    });
  });

  it("keeps going when one mail store or email delivery fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.getAppSetting).mockReturnValue("v1" as never);
    vi.mocked(db.createMail).mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("smtp down"));
    await expect(notifyLegalUpdate()).resolves.toBeUndefined();
    expect(db.createMail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    errors.mockRestore();
  });
});
