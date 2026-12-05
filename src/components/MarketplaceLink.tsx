import { Link } from "@tanstack/react-router";
import { useTranslation } from "@/lib/i18n";

/** Plain text marketplace shortcut, shown in the landing, dashboard and legal page headers. */
export function MarketplaceLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link to="/marketplace" className={className ?? "text-sm font-semibold hover:text-primary"}>
      {t.landing.marketplace}
    </Link>
  );
}
