import { createFileRoute, Link } from "@tanstack/react-router";
import { ThemeToggle } from "@/components/ThemeToggle";
import { PricingPlans } from "@/components/PricingPlans";
import { useEffect, useState } from "react";
import { getSessionUser } from "@/lib/auth";
import { useTranslation, type DemoBot } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      {
        name: "description",
        content: "Visual constructor for Telegram and Discord bots",
      },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const DEMO_ROTATE_MS = 8000;

function MiniBotCard({ bot, subtitle }: { bot: DemoBot; subtitle: string }) {
  return (
    <div className="rounded-3xl border bg-card p-5 shadow-2xl animate-in fade-in-0 slide-in-from-bottom-4 duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]">
      <div className="flex items-center gap-3 border-b pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
          {bot.name.charAt(0)}
        </div>
        <div>
          <p className="font-semibold">{bot.name}</p>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <div className="space-y-3 py-5 text-sm">
        {bot.chat.map((line, i) => {
          if (line.kind === "buttons") {
            return (
              <div key={i} className="grid grid-cols-2 gap-2">
                {line.items.map((b) => (
                  <span key={b} className="rounded-xl bg-secondary py-2 text-center text-primary">
                    {b}
                  </span>
                ))}
              </div>
            );
          }
          if (line.kind === "user") {
            return (
              <p
                key={i}
                className="ml-auto max-w-[60%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-primary-foreground"
              >
                {line.text}
              </p>
            );
          }
          return (
            <p key={i} className="max-w-[80%] rounded-2xl rounded-tl-sm bg-bubble px-4 py-2.5">
              {line.text}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function Index() {
  const [signedIn, setSignedIn] = useState(false);
  const [demoIndex, setDemoIndex] = useState(0);
  const [origin, setOrigin] = useState("");
  const { t } = useTranslation();
  useEffect(() => {
    getSessionUser().then((user) => setSignedIn(!!user));
    setOrigin(window.location.origin);
  }, []);
  const mcpConfig = `{
  "mcpServers": {
    "botforge": {
      "type": "http",
      "url": "${origin || "https://projectdomain.com"}/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}`;
  const demos = t.landing.demoBots;
  const demoCount = demos.length;
  useEffect(() => {
    // Start at a random demo and rotate through the bot examples.
    setDemoIndex(Math.floor(Math.random() * demoCount));
    const id = setInterval(() => setDemoIndex((i) => (i + 1) % demoCount), DEMO_ROTATE_MS);
    return () => clearInterval(id);
  }, [demoCount]);
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="font-display text-xl font-bold">
          Bot<span className="text-primary">Forge</span>
        </span>
        <div className="flex items-center gap-4">
          <Link to="/marketplace" className="text-sm font-semibold hover:text-primary">
            {t.landing.marketplace}
          </Link>
          <Link to="/pricing" className="text-sm font-semibold hover:text-primary">
            {t.pricing.nav}
          </Link>
          <ThemeToggle />
          <Link
            to={signedIn ? "/dashboard" : "/auth"}
            className="rounded-full bg-secondary px-5 py-2 text-sm font-semibold hover:bg-muted"
          >
            {signedIn ? t.landing.dashboard : t.landing.signIn}
          </Link>
        </div>
      </header>

      <section className="bg-glow">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 md:grid-cols-2 md:py-28">
          <div>
            <span className="inline-block rounded-full border px-3 py-1 text-xs text-muted-foreground">
              {t.landing.badge}
            </span>
            <h1 className="mt-6 text-4xl font-bold leading-tight md:text-6xl">
              {t.landing.heroTitle1}
              <br />
              {t.landing.heroTitle2}
            </h1>
            <p className="mt-6 max-w-md text-lg text-muted-foreground">{t.landing.heroSubtitle}</p>
            <div id="start" className="mt-10 flex flex-wrap gap-4">
              <Link
                to="/dashboard"
                className="rounded-full bg-primary px-7 py-3.5 font-semibold text-primary-foreground transition hover:opacity-90"
              >
                {t.landing.createFree}
              </Link>
              <a
                href="#how"
                className="rounded-full border px-7 py-3.5 font-semibold hover:bg-secondary"
              >
                {t.landing.howItWorks}
              </a>
            </div>
          </div>

          <MiniBotCard
            key={demoIndex}
            bot={demos[demoIndex % demos.length]!}
            subtitle={t.landing.demoSubtitle}
          />
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-6 py-24">
        <h2 className="text-3xl font-bold md:text-4xl">{t.landing.featuresTitle}</h2>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {t.landing.features.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border bg-card p-6 transition hover:border-primary"
            >
              <h3 className="text-lg font-semibold">{f.title}</h3>
              <p className="mt-3 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 pb-24">
        <h2 className="text-3xl font-bold md:text-4xl">{t.landing.stepsTitle}</h2>
        <div className="mt-12 grid gap-8 md:grid-cols-3">
          {t.landing.steps.map((s, i) => (
            <div key={s.title}>
              <span className="font-display text-5xl font-bold text-accent">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-4 text-xl font-semibold">{s.title}</h3>
              <p className="mt-2 text-muted-foreground">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="ai" className="mx-auto max-w-6xl px-6 pb-24">
        <div className="rounded-3xl border bg-card p-8 md:p-12">
          <span className="inline-block rounded-full border px-3 py-1 text-xs text-muted-foreground">
            {t.landing.ai.badge}
          </span>
          <h2 className="mt-4 text-3xl font-bold md:text-4xl">{t.landing.ai.title}</h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">{t.landing.ai.subtitle}</p>
          <div className="mt-10 grid gap-10 lg:grid-cols-2">
            <ol className="space-y-6">
              {t.landing.ai.steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="font-display text-2xl font-bold text-accent">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span>
                    <span className="block font-semibold">{s.title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{s.desc}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="rounded-2xl border bg-background/60 p-5">
              <p className="text-sm font-semibold">{t.landing.ai.configLabel}</p>
              <pre className="mt-3 overflow-x-auto rounded-xl bg-secondary p-4 text-xs leading-relaxed">
                <code>{mcpConfig}</code>
              </pre>
              <p className="mt-3 text-xs text-muted-foreground">{t.landing.ai.configHint}</p>
              <Link
                to={signedIn ? "/account" : "/auth"}
                className="mt-4 inline-block text-sm font-semibold text-primary hover:underline"
              >
                {t.landing.ai.docsLink} →
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-6 pb-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold md:text-4xl">{t.pricing.title}</h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">{t.pricing.subtitle}</p>
          </div>
          <Link to="/pricing" className="text-sm font-semibold text-primary hover:underline">
            {t.pricing.details} →
          </Link>
        </div>
        <div className="mt-10">
          <PricingPlans signedIn={signedIn} />
        </div>
        <p className="mt-6 text-xs text-muted-foreground">{t.pricing.footnote}</p>
      </section>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        © 2026 BotForge
      </footer>
    </div>
  );
}
