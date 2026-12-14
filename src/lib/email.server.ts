// Transactional email over SMTP (nodemailer). Server-only: import dynamically
// from server-fn handlers, never at module top level of client code.
//
// Configuration (all via env):
//   SMTP_URL     full connection URL, e.g. smtp://user:pass@smtp.example.com:587
//                (wins over the individual SMTP_* variables)
//   SMTP_HOST    SMTP server host
//   SMTP_PORT    port, defaults to 587
//   SMTP_SECURE  "1" for an implicit TLS connection (usually port 465)
//   SMTP_USER / SMTP_PASS  credentials when the server needs auth
//   MAIL_FROM    From header, e.g. "AnyConstructor <no-reply@anyconstructor.app>"
//   APP_BASE_URL public origin used in email links
//
// When SMTP is not configured the app keeps running: reset requests still land
// in the in-app mailbox, and local development surfaces confirmation codes on
// screen instead of failing sign-in. Production refuses to start a sign-in
// challenge without a working transport, so codes can never leak to the caller.

import { createTransport, type Transporter } from "nodemailer";

import { createLogger } from "./logger";

const log = createLogger({ component: "email" });

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
};

let transport: Transporter | null = null;

function smtpUrl(): string | null {
  const url = process.env["SMTP_URL"]?.trim();
  return url || null;
}

function mailFrom(): string {
  return process.env["MAIL_FROM"]?.trim() || "AnyConstructor <no-reply@anyconstructor.local>";
}

/** True when enough env is set for the app to attempt SMTP delivery. */
export function isEmailConfigured(): boolean {
  if (smtpUrl()) return true;
  return Boolean(process.env["SMTP_HOST"]?.trim() && process.env["MAIL_FROM"]?.trim());
}

function getTransport(): Transporter {
  if (transport) return transport;
  const url = smtpUrl();
  if (url) {
    transport = createTransport(url);
    return transport;
  }
  const user = process.env["SMTP_USER"]?.trim();
  const pass = process.env["SMTP_PASS"];
  const port = Number(process.env["SMTP_PORT"]) || 587;
  // sendEmail only reaches this branch when SMTP_HOST and MAIL_FROM are set.
  transport = createTransport({
    host: process.env["SMTP_HOST"]!.trim(),
    port,
    secure: process.env["SMTP_SECURE"] === "1" || port === 465,
    ...(user ? { auth: { user, pass: pass ?? "" } } : {}),
  });
  return transport;
}

/**
 * Sends one plain-text email. Returns false when SMTP is not configured or the
 * transport fails; the caller decides whether that is fatal.
 */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  if (!isEmailConfigured()) return false;
  try {
    await getTransport().sendMail({
      from: mailFrom(),
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
    return true;
  } catch (err) {
    log.error("Failed to send email", { err, to: message.to });
    return false;
  }
}
