import { Link } from "@tanstack/react-router";
import { useTranslation } from "@/lib/i18n";

export function SiteFooter() {
  const { t } = useTranslation();
  return (
    <footer className="border-t bg-card/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="font-display text-xl font-bold">
            Any<span className="text-primary">Constructor</span>
          </span>
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">{t.footer.tagline}</p>
        </div>

        <nav aria-label={t.footer.product}>
          <h2 className="text-sm font-semibold">{t.footer.product}</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
            <li>
              <Link to="/" hash="features" className="hover:text-primary">
                {t.footer.features}
              </Link>
            </li>
            <li>
              <Link to="/" hash="how" className="hover:text-primary">
                {t.footer.howItWorks}
              </Link>
            </li>
            <li>
              <Link to="/marketplace" className="hover:text-primary">
                {t.footer.marketplace}
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label={t.footer.developers}>
          <h2 className="text-sm font-semibold">{t.footer.developers}</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
            <li>
              <Link to="/dashboard" className="hover:text-primary">
                {t.footer.dashboard}
              </Link>
            </li>
            <li>
              <a
                href="https://github.com/zhenya194/anyconstructor"
                target="_blank"
                rel="noreferrer"
                className="hover:text-primary"
              >
                GitHub
              </a>
            </li>
          </ul>
        </nav>

        <nav aria-label={t.footer.legal}>
          <h2 className="text-sm font-semibold">{t.footer.legal}</h2>
          <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
            <li>
              <Link to="/privacy" className="hover:text-primary">
                {t.footer.privacy}
              </Link>
            </li>
            <li>
              <Link to="/terms" className="hover:text-primary">
                {t.footer.terms}
              </Link>
            </li>
            <li>
              <a href="mailto:support@anyconstructor.app" className="hover:text-primary">
                support@anyconstructor.app
              </a>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t">
        <div className="mx-auto max-w-6xl px-6 py-6 text-center text-xs text-muted-foreground">
          {t.footer.rights}
        </div>
      </div>
    </footer>
  );
}
