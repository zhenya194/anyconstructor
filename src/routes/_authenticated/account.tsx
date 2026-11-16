import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ChevronRight, MonitorSmartphone } from "lucide-react";
import { signOut, updateDisplayName, updateLocale, updatePassword } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { useTranslation, LOCALES, type Locale } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const { t, locale, setLocale } = useTranslation();

  const [name, setName] = useState(user.display_name ?? "");
  const [password, setPassword] = useState("");
  const [selectedLocale, setSelectedLocale] = useState<Locale>(locale);
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);

  useEffect(() => {
    setSelectedLocale(locale);
  }, [locale]);

  async function submitName(e: FormEvent) {
    e.preventDefault();
    setSavingName(true);
    try {
      await updateDisplayName({ data: { name } });
      await router.invalidate();
      toast.success(t.account.nameSaved);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingName(false);
    }
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await updatePassword({ data: { password } });
      setPassword("");
      toast.success(t.account.passwordUpdated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPassword(false);
    }
  }

  async function submitLocale(e: FormEvent) {
    e.preventDefault();
    setSavingLocale(true);
    try {
      await updateLocale({ data: { locale: selectedLocale } });
      setLocale(selectedLocale);
      await router.invalidate();
      toast.success(t.account.languageSaved);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingLocale(false);
    }
  }

  async function signOutUser() {
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  const field =
    "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";
  const button =
    "rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
            {t.account.backToBots}
          </Link>
          <div className="flex items-center gap-4">
            <MailButton />
            <ThemeToggle />
            <button
              onClick={signOutUser}
              className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold hover:bg-muted"
            >
              {t.account.signOut}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-bold">{t.account.accountSettings}</h1>
        <p className="mt-2 text-muted-foreground">{user.email}</p>

        <form onSubmit={submitLocale} className="mt-8 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">{t.account.language}</h2>
          <p className="text-sm text-muted-foreground">{t.account.languageHint}</p>
          <select
            value={selectedLocale}
            onChange={(e) => setSelectedLocale(e.target.value as Locale)}
            className={field}
          >
            {LOCALES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel} ({l.label})
              </option>
            ))}
          </select>
          <button disabled={savingLocale} className={button}>
            {savingLocale ? t.account.saving : t.account.saveLanguage}
          </button>
        </form>

        <form onSubmit={submitName} className="mt-6 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">{t.account.displayName}</h2>
          <p className="text-sm text-muted-foreground">{t.account.nameUsedIn}</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.account.namePlaceholder}
            maxLength={64}
            className={field}
          />
          <button disabled={savingName} className={button}>
            {savingName ? t.account.saving : t.account.saveName}
          </button>
        </form>

        <Link
          to="/sessions"
          className="mt-6 flex items-center justify-between gap-4 rounded-2xl border bg-card p-6 transition hover:border-primary"
        >
          <span className="flex items-center gap-4">
            <MonitorSmartphone className="h-6 w-6 shrink-0 text-muted-foreground" />
            <span>
              <span className="block font-semibold">{t.sessions.title}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">
                {t.sessions.subtitle}
              </span>
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
        </Link>

        <form onSubmit={submitPassword} className="mt-6 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">{t.account.passwordSection}</h2>
          <p className="text-sm text-muted-foreground">{t.account.newPasswordHint}</p>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.account.newPasswordPlaceholder}
            className={field}
          />
          <button disabled={savingPassword} className={button}>
            {savingPassword ? t.account.saving : t.account.updatePassword}
          </button>
        </form>
      </main>
    </div>
  );
}
