import { Link } from "@tanstack/react-router";
import { MarketplaceLink } from "@/components/MarketplaceLink";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useTranslation } from "@/lib/i18n";

export function SiteHeader({
  signedIn,
  showMarketplace = false,
}: {
  signedIn: boolean;
  /** The marketplace shortcut is part of the landing, dashboard and legal page headers. */
  showMarketplace?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
      <Link to="/" className="font-display text-xl font-bold">
        Any<span className="text-primary">Constructor</span>
      </Link>
      <div className="flex items-center gap-4">
        {showMarketplace && <MarketplaceLink />}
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
