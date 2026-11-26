import { Link } from "@tanstack/react-router";
import { useTranslation } from "@/lib/i18n";

/** Marketplace shortcut shown in every app header, signed in or not. */
export function MarketplaceLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link to="/marketplace" className={className ?? "text-sm font-semibold hover:text-primary"}>
      {t.landing.marketplace}
    </Link>
  );
}
