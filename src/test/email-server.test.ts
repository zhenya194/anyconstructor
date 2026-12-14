import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({ createTransport: hoisted.createTransport }));

const ENV_KEYS = [
  "SMTP_URL",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "MAIL_FROM",
];

async function loadModule() {
  vi.resetModules();
  return import("@/lib/email.server");
}

describe("email server", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    hoisted.createTransport.mockReset();
    hoisted.sendMail.mockReset();
    hoisted.createTransport.mockReturnValue({ sendMail: hoisted.sendMail });
    hoisted.sendMail.mockResolvedValue({});
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it("reports whether SMTP is configured", async () => {
    const email = await loadModule();
    expect(email.isEmailConfigured()).toBe(false);

    process.env["SMTP_URL"] = " smtp://user:pass@smtp.test:587 ";
    expect(email.isEmailConfigured()).toBe(true);

    delete process.env["SMTP_URL"];
    process.env["SMTP_HOST"] = "smtp.test";
    expect(email.isEmailConfigured()).toBe(false);
    process.env["MAIL_FROM"] = "Bot <bot@test>";
    expect(email.isEmailConfigured()).toBe(true);
  });

  it("sends through the SMTP url transport and reuses it", async () => {
    process.env["SMTP_URL"] = "smtp://user:pass@smtp.test:587";
    process.env["MAIL_FROM"] = "Bot <bot@test>";
    const email = await loadModule();

    await expect(email.sendEmail({ to: "a@test", subject: "Hi", text: "Body" })).resolves.toBe(
      true,
    );
    await expect(email.sendEmail({ to: "b@test", subject: "Again", text: "Body" })).resolves.toBe(
      true,
    );

    expect(hoisted.createTransport).toHaveBeenCalledTimes(1);
    expect(hoisted.createTransport).toHaveBeenCalledWith("smtp://user:pass@smtp.test:587");
    expect(hoisted.sendMail).toHaveBeenCalledWith({
      from: "Bot <bot@test>",
      to: "a@test",
      subject: "Hi",
      text: "Body",
    });
  });

  it("builds a host transport with optional auth and TLS defaults", async () => {
    process.env["SMTP_HOST"] = "smtp.test";
    process.env["MAIL_FROM"] = "Bot <bot@test>";
    process.env["SMTP_PORT"] = "465";
    process.env["SMTP_USER"] = "user";
    process.env["SMTP_SECURE"] = "1";
    const email = await loadModule();

    await email.sendEmail({ to: "a@test", subject: "Hi", text: "Body" });
    expect(hoisted.createTransport).toHaveBeenCalledWith({
      host: "smtp.test",
      port: 465,
      secure: true,
      auth: { user: "user", pass: "" },
    });

    hoisted.createTransport.mockClear();
    vi.resetModules();
    delete process.env["SMTP_USER"];
    delete process.env["SMTP_PORT"];
    delete process.env["SMTP_SECURE"];
    const second = await import("@/lib/email.server");
    await second.sendEmail({ to: "a@test", subject: "Hi", text: "Body" });
    expect(hoisted.createTransport).toHaveBeenCalledWith({
      host: "smtp.test",
      port: 587,
      secure: false,
    });
  });

  it("uses the default port when the env value is not a number", async () => {
    process.env["SMTP_HOST"] = "smtp.test";
    process.env["SMTP_PORT"] = "not-a-number";
    process.env["MAIL_FROM"] = "Bot <bot@test>";
    const email = await loadModule();

    await email.sendEmail({ to: "a@test", subject: "Hi", text: "Body" });
    expect(hoisted.createTransport).toHaveBeenCalledWith({
      host: "smtp.test",
      port: 587,
      secure: false,
    });
  });

  it("uses the default from header when MAIL_FROM is not set", async () => {
    process.env["SMTP_URL"] = "smtp://smtp.test";
    const email = await loadModule();

    await email.sendEmail({ to: "a@test", subject: "Hi", text: "Body" });
    expect(hoisted.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "AnyConstructor <no-reply@anyconstructor.local>" }),
    );
  });

  it("returns false when SMTP is missing or delivery fails", async () => {
    const email = await loadModule();
    await expect(email.sendEmail({ to: "a@test", subject: "Hi", text: "Body" })).resolves.toBe(
      false,
    );
    expect(hoisted.createTransport).not.toHaveBeenCalled();

    process.env["SMTP_URL"] = "smtp://smtp.test";
    vi.resetModules();
    const configured = await import("@/lib/email.server");
    hoisted.sendMail.mockRejectedValueOnce(new Error("smtp down"));
    await expect(configured.sendEmail({ to: "a@test", subject: "Hi", text: "Body" })).resolves.toBe(
      false,
    );
  });
});
