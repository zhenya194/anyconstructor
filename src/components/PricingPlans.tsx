import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "@/lib/i18n";

interface Plan {
  name: string;
  price: string;
  period: string;
  desc: string;
  features: string[];
}

function PlanCard({
  plan,
  highlighted,
  badge,
  children,
}: {
  plan: Plan;
  highlighted?: boolean;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`relative flex flex-col rounded-3xl border bg-card p-8 ${
        highlighted ? "border-primary shadow-xl ring-1 ring-primary" : ""
      }`}
    >
      {badge && (
        <span className="absolute -top-3 right-8 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
          {badge}
        </span>
      )}
      <h3 className="font-display text-xl font-bold">{plan.name}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{plan.desc}</p>
      <p className="mt-6 flex items-baseline gap-2">
        <span className="text-4xl font-bold">{plan.price}</span>
        <span className="text-sm text-muted-foreground">{plan.period}</span>
      </p>
      <ul className="mt-6 flex-1 space-y-3 text-sm">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      <div className="mt-8">{children}</div>
    </div>
  );
}

export function PricingPlans({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation();
  const { pricing } = t;

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <PlanCard plan={pricing.free}>
        <Link
          to={signedIn ? "/dashboard" : "/auth"}
          className="block rounded-full border px-5 py-3 text-center font-semibold transition hover:bg-secondary"
        >
          {pricing.free.cta}
        </Link>
      </PlanCard>

      <PlanCard plan={pricing.pro} highlighted badge={pricing.pro.badge}>
        <button
          type="button"
          disabled
          title={pricing.pro.note}
          className="w-full cursor-not-allowed rounded-full bg-primary px-5 py-3 font-semibold text-primary-foreground opacity-50"
        >
          {pricing.pro.cta}
        </button>
        <p className="mt-3 text-center text-xs text-muted-foreground">{pricing.pro.note}</p>
      </PlanCard>
    </div>
  );
}
