import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Download, MonitorSmartphone, Trash2 } from "lucide-react";
import {
  confirmEmailChange,
  deleteAccount,
  exportAccountData,
  getNotificationSettings,
  requestEmailChange,
  resendEmailChangeCode,
  signOut,
  updateDisplayName,
  updateLocale,
  updateNotificationSettings,
  updatePassword,
} from "@/lib/auth";
import { downloadBlob } from "@/lib/download";
import { normalizeVerificationCode } from "@/lib/verification-code";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { localizeServerError, useTranslation, LOCALES, type Locale } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountPage,
});

const field =
  "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";
const button =
  "rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

function AccountPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const qc = useQueryClient();
  const { t, locale, setLocale } = useTranslation();

  const [name, setName] = useState(user.display_name ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [selectedLocale, setSelectedLocale] = useState<Locale>(locale);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailChallenge, setEmailChallenge] = useState<{
    challengeId: string;
    email: string;
    devCode: string | null;
  } | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);
  const [botDownEmail, setBotDownEmail] = useState(true);
  const [notificationsLoaded, setNotificationsLoaded] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSelectedLocale(locale);
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    getNotificationSettings()
      .then((settings) => {
        if (cancelled) return;
        setBotDownEmail(settings.botDownEmail);
        setNotificationsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setNotificationsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Any in-flight account write locks the others, so a slow request cannot race a second one.
  const busy =
    savingName ||
    savingPassword ||
    savingLocale ||
    savingNotifications ||
    savingEmail ||
    deleting ||
    exporting;

  async function submitEmail(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setSavingEmail(true);
    try {
      const challenge = await requestEmailChange({
        data: { email: newEmail, password: emailPassword },
      });
      setEmailChallenge(challenge);
      setEmailCode("");
      setEmailPassword("");
      toast.success(t.account.emailChangeSent);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingEmail(false);
    }
  }

  async function confirmEmail(e: FormEvent) {
    e.preventDefault();
    if (busy || !emailChallenge) return;
    setSavingEmail(true);
    try {
      await confirmEmailChange({
        data: { challengeId: emailChallenge.challengeId, code: emailCode },
      });
      setEmailChallenge(null);
      setNewEmail("");
      setEmailCode("");
      await router.invalidate();
      toast.success(t.account.emailChanged);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingEmail(false);
    }
  }

  async function resendEmailCode() {
    if (busy || !emailChallenge) return;
    setSavingEmail(true);
    try {
      const result = await resendEmailChangeCode({
        data: { challengeId: emailChallenge.challengeId },
      });
      setEmailChallenge({ ...emailChallenge, devCode: result.devCode });
      setEmailCode("");
      toast.success(t.auth.resendSent);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingEmail(false);
    }
  }

  function cancelEmailChangeRequest() {
    setEmailChallenge(null);
    setEmailCode("");
    setEmailPassword("");
  }

  async function submitName(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setSavingName(true);
    try {
      await updateDisplayName({ data: { name } });
      await router.invalidate();
      toast.success(t.account.nameSaved);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingName(false);
    }
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setSavingPassword(true);
    try {
      await updatePassword({ data: { currentPassword, password } });
      setCurrentPassword("");
      setPassword("");
      toast.success(t.account.passwordUpdated);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingPassword(false);
    }
  }

  async function submitLocale(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setSavingLocale(true);
    try {
      await updateLocale({ data: { locale: selectedLocale } });
      setLocale(selectedLocale);
      await router.invalidate();
      toast.success(t.account.languageSaved);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingLocale(false);
    }
  }

  async function submitNotifications(e: FormEvent) {
    e.preventDefault();
    if (busy || !notificationsLoaded) return;
    setSavingNotifications(true);
    try {
      const settings = await updateNotificationSettings({ data: { botDownEmail } });
      setBotDownEmail(settings.botDownEmail);
      toast.success(t.account.notificationsSaved);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingNotifications(false);
    }
  }

  async function signOutUser() {
    // Drop cached queries before leaving so the next person at this browser
    // never sees this user's bots/mail/sessions, even briefly.
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function exportData() {
    if (busy) return;
    setExporting(true);
    try {
      const file = await exportAccountData();
      downloadBlob(new Blob([file.content], { type: "application/json" }), file.filename);
      toast.success(t.account.exportReady);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setExporting(false);
    }
  }

  async function removeAccount() {
    if (busy) return;
    setDeleting(true);
    try {
      await deleteAccount({ data: { password: deletePassword } });
      toast.success(t.account.accountDeleted);
      setDeleteOpen(false);
      await qc.cancelQueries();
      qc.clear();
      navigate({ to: "/", replace: true });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setDeleting(false);
    }
  }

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

        {!user.is_admin && (
          <form
            onSubmit={emailChallenge ? confirmEmail : submitEmail}
            className="mt-8 space-y-3 rounded-2xl border bg-card p-6"
          >
            <h2 className="font-semibold">{t.account.emailSection}</h2>
            <p className="text-sm text-muted-foreground">{t.account.emailHint}</p>
            {emailChallenge ? (
              <>
                <p className="text-sm font-semibold">{emailChallenge.email}</p>
                <label className="block text-sm font-medium" htmlFor="email-code">
                  {t.account.emailCodeLabel}
                </label>
                <input
                  id="email-code"
                  className={`${field} text-center text-lg uppercase tracking-[0.4em]`}
                  value={emailCode}
                  onChange={(e) => setEmailCode(normalizeVerificationCode(e.target.value))}
                  maxLength={6}
                  autoComplete="one-time-code"
                  autoFocus
                  required
                />
                {emailChallenge.devCode && (
                  <p className="rounded-xl border bg-secondary/40 p-3 text-sm text-muted-foreground">
                    {t.auth.devCodeNote(emailChallenge.devCode)}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-4">
                  <button disabled={savingEmail || emailCode.length < 6} className={button}>
                    {savingEmail ? t.account.saving : t.account.confirmEmailChange}
                  </button>
                  <button
                    type="button"
                    onClick={resendEmailCode}
                    disabled={savingEmail}
                    className="text-sm text-primary"
                  >
                    {t.auth.resendCode}
                  </button>
                  <button
                    type="button"
                    onClick={cancelEmailChangeRequest}
                    disabled={savingEmail}
                    className="text-sm text-muted-foreground"
                  >
                    {t.account.cancelEmailChange}
                  </button>
                </div>
              </>
            ) : (
              <>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={t.account.newEmailPlaceholder}
                  maxLength={254}
                  className={field}
                />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={emailPassword}
                  onChange={(e) => setEmailPassword(e.target.value)}
                  placeholder={t.account.currentPasswordPlaceholder}
                  className={field}
                />
                <button disabled={savingEmail} className={button}>
                  {savingEmail ? t.account.saving : t.account.sendCode}
                </button>
              </>
            )}
          </form>
        )}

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

        <form
          id="notifications"
          onSubmit={submitNotifications}
          className="mt-6 space-y-3 rounded-2xl border bg-card p-6"
        >
          <h2 className="font-semibold">{t.account.notificationsSection}</h2>
          <p className="text-sm text-muted-foreground">{t.account.notificationsHint}</p>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={botDownEmail}
              disabled={!notificationsLoaded || savingNotifications}
              onChange={(e) => setBotDownEmail(e.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <span>
              <span className="block text-sm font-medium">{t.account.botDownEmailLabel}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">
                {t.account.botDownEmailHint}
              </span>
            </span>
          </label>
          <button disabled={!notificationsLoaded || savingNotifications} className={button}>
            {savingNotifications ? t.account.saving : t.account.saveNotifications}
          </button>
        </form>

        <form onSubmit={submitName} className="mt-6 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">{t.account.displayName}</h2>
          <p className="text-sm text-muted-foreground">{t.account.nameUsedIn}</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.account.namePlaceholder}
            maxLength={80}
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
          <label className="block text-sm font-medium" htmlFor="current-password">
            {t.account.currentPassword}
          </label>
          <input
            id="current-password"
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder={t.account.currentPasswordPlaceholder}
            className={field}
          />
          <input
            type="password"
            required
            minLength={6}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.account.newPasswordPlaceholder}
            className={field}
          />
          <button disabled={savingPassword} className={button}>
            {savingPassword ? t.account.saving : t.account.updatePassword}
          </button>
        </form>

        <section className="mt-6 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">{t.account.exportSection}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.account.exportHint}</p>
          <button
            type="button"
            onClick={exportData}
            disabled={busy}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-secondary px-5 py-3 text-sm font-semibold hover:bg-muted disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {exporting ? t.account.exporting : t.account.exportData}
          </button>
        </section>

        <section className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/5 p-6">
          <h2 className="font-semibold text-destructive">{t.account.dangerZone}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.account.dangerHint}</p>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-destructive px-5 py-3 text-sm font-semibold text-destructive-foreground hover:opacity-90"
          >
            <Trash2 className="h-4 w-4" />
            {t.account.deleteAccount}
          </button>
        </section>
      </main>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) setDeletePassword("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.account.deleteAccountTitle}</DialogTitle>
            <DialogDescription>{t.account.deleteAccountBody}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="delete-account-password">
              {t.account.deleteAccountPassword}
            </label>
            <input
              id="delete-account-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder={t.account.deleteAccountPasswordPlaceholder}
              className={field}
            />
          </div>
          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="rounded-xl bg-secondary px-5 py-3 text-sm font-semibold hover:bg-muted"
            >
              {t.account.cancel}
            </button>
            <button
              type="button"
              onClick={removeAccount}
              disabled={deleting || !deletePassword}
              className="inline-flex items-center gap-2 rounded-xl bg-destructive px-5 py-3 text-sm font-semibold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              {deleting ? t.account.deleting : t.account.deleteAccountForever}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
