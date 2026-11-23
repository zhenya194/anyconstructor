/**
 * Subscription plans and the limits each one enforces. Keep in sync with the
 * feature lists on the pricing page (`pricing.free` / `pricing.pro` in i18n).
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
