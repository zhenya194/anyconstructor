import { Link } from "@tanstack/react-router";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useTranslation } from "@/lib/i18n";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation();
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
      <Link to="/" className="font-display text-xl font-bold">
        Bot<span className="text-primary">Forge</span>
      </Link>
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
  );
}
