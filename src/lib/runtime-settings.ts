/**
 * Tiny mutable cache for settings that synchronous DB helpers need.
 *
 * `db.server.ts` computes an account's effective plan while signing a user in;
 * it cannot await `app-settings.server.ts` (which itself imports the DB) there.
 * Instead the server refreshes this cache whenever settings load or change.
 */
let promoProEmails = "";

export function setRuntimePromoEmails(value: string): void {
  promoProEmails = value;
}

export function getRuntimePromoEmails(): string {
  return promoProEmails;
}
