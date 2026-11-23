/**
 * Subscription plans and the limits each one enforces. Keep in sync with the
 * feature lists on the pricing page (`pricing.free` / `pricing.pro` in i18n).
 *
 * Payment is not connected yet: Pro is granted to the emails listed in the
 * PROMO_PRO_EMAILS environment variable (comma/whitespace separated).
 */
export const PLAN_HOSTED_BOTS = {
  free: 1,
  pro: 10,
} as const;

export type PlanId = keyof typeof PLAN_HOSTED_BOTS;

/** Maps an arbitrary stored plan value to a known plan; anything else is free. */
export function normalizePlan(plan: string | null | undefined): PlanId {
  return plan === "pro" ? "pro" : "free";
}

/** How many bots the plan may host (running or starting) at the same time. */
export function hostedBotLimit(plan: string | null | undefined): number {
  return PLAN_HOSTED_BOTS[normalizePlan(plan)];
}

/** Parses the comma/semicolon/whitespace-separated PROMO_PRO_EMAILS allowlist. */
export function parsePromoEmails(raw: string | null | undefined): Set<string> {
  const emails = new Set<string>();
  for (const part of (raw ?? "").split(/[\s,;]+/)) {
    const email = part.trim().toLowerCase();
    if (email) emails.add(email);
  }
  return emails;
}
/**
 * Effective plan of an account: a promo email is Pro regardless of the stored
 * plan; otherwise the stored plan decides (anything unknown counts as free).
 */
export function effectivePlan(
  storedPlan: string | null | undefined,
  email: string,
  promoEmails: string | null | undefined,
): PlanId {
  return parsePromoEmails(promoEmails).has(email.trim().toLowerCase())
    ? "pro"
    : normalizePlan(storedPlan);
}
