import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PricingPlans } from "@/components/PricingPlans";
import { getSessionUser } from "@/lib/auth";
import { useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing — BotForge" },
      {
        name: "description",
        content: "BotForge plans: start free with one hosted bot or host up to ten with Pro.",
      },
      { property: "og:title", content: "Pricing — BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Pricing,
});

function Pricing() {
  const { t } = useTranslation();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    getSessionUser().then((user) => setSignedIn(!!user));
  }, []);

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">
            Bot<span className="text-primary">Forge</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <Link
              to="/marketplace"
              className="hidden rounded-full px-4 py-2 font-semibold hover:bg-secondary sm:inline"
            >
              {t.landing.marketplace}
            </Link>
            <Link to="/pricing" className="rounded-full bg-secondary px-4 py-2 font-semibold">
              {t.pricing.nav}
            </Link>
            <ThemeToggle />
            <Link
              to={signedIn ? "/dashboard" : "/auth"}
              className="rounded-full bg-primary px-4 py-2 font-semibold text-primary-foreground hover:opacity-90"
            >
              {signedIn ? t.landing.dashboard : t.landing.signIn}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-16">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-block rounded-full border px-3 py-1 text-xs text-muted-foreground">
            {t.pricing.badge}
          </span>
          <h1 className="mt-6 text-4xl font-bold md:text-5xl">{t.pricing.title}</h1>
          <p className="mt-4 text-lg text-muted-foreground">{t.pricing.subtitle}</p>
        </div>

        <div className="mt-12">
          <PricingPlans signedIn={signedIn} />
        </div>

        <p className="mt-8 text-center text-xs text-muted-foreground">{t.pricing.footnote}</p>
      </main>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        © 2026 BotForge
      </footer>
    </div>
  );
}
