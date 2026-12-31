// Service-wide notice for Privacy Policy / Terms of Use updates.
//
// The documents ship with the app; LEGAL_VERSION in legal.ts changes with them.
// On start the server compares that version with the last announced one stored
// in app_settings. The first run stores it silently; a later change notifies
// every account with an in-app mail and an email copy (best effort).
import { createLogger } from "./logger";

const log = createLogger({ component: "legal" });

const SETTING_KEY = "legal_version";

export async function notifyLegalUpdate(): Promise<void> {
  const db = await import("./db.server");
  const { LEGAL_VERSION } = await import("./legal");
  const stored = db.getAppSetting(SETTING_KEY);
  if (stored === LEGAL_VERSION) return;
  db.saveAppSetting(SETTING_KEY, LEGAL_VERSION, new Date().toISOString());
  // First start after this feature shipped: remember the baseline, do not spam.
  if (!stored) return;

  const { mailStrings } = await import("./i18n/server-mail");
  // Startup job: there is no request, so do not read Accept-Language.
  const { storedContentLocale } = await import("./server-locale.server");
  const { sendEmail } = await import("./email.server");
  for (const user of db.listAllUsers()) {
    const mails = mailStrings(storedContentLocale(user.locale));
    const body = mails.legalUpdatedBody;
    try {
      db.createMail(user.id, mails.legalUpdatedSubject, body, "legal");
    } catch (err) {
      log.error("Failed to store legal update mail", { err, userId: user.id });
    }
    try {
      await sendEmail({ to: user.email, subject: mails.legalUpdatedSubject, text: body });
    } catch (err) {
      log.error("Failed to email legal update", { err, userId: user.id });
    }
  }
}
