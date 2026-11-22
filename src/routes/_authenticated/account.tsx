import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Copy, KeyRound, MonitorSmartphone, Trash2 } from "lucide-react";
import {
  deleteAccount,
  signOut,
  updateDisplayName,
  updateLocale,
  updatePassword,
} from "@/lib/auth";
import { createMcpToken, listMcpTokens, revokeMcpToken, type McpTokenView } from "@/lib/mcp-tokens";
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
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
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
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSelectedLocale(locale);
  }, [locale]);

  async function submitName(e: FormEvent) {
    e.preventDefault();
    if (savingName || savingPassword || savingLocale || deleting) return;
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
    if (savingName || savingPassword || savingLocale || deleting) return;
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
    if (savingName || savingPassword || savingLocale || deleting) return;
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

  async function signOutUser() {
    // Drop cached queries before leaving so the next person at this browser
    // never sees this user's bots/mail/sessions, even briefly.
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  async function removeAccount() {
    if (savingName || savingPassword || savingLocale || deleting) return;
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

        <section className="mt-8 flex items-center justify-between gap-4 rounded-2xl border bg-card p-6">
          <div>
            <h2 className="font-semibold">{t.account.plan}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t.account.planHint}</p>
          </div>
          <span className="shrink-0 rounded-full bg-primary/10 px-4 py-1.5 text-sm font-semibold text-primary">
            {user.plan === "pro" ? t.pricing.pro.name : t.pricing.free.name}
          </span>
        </section>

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

        <McpTokensCard />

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

/** Personal MCP tokens: the user connects their own AI client to `/mcp`. */
function McpTokensCard() {
  const { t } = useTranslation();
  const [tokens, setTokens] = useState<McpTokenView[]>([]);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [endpoint, setEndpoint] = useState("/mcp");

  useEffect(() => {
    setEndpoint(`${window.location.origin}/mcp`);
    listMcpTokens()
      .then(setTokens)
      .catch(() => undefined);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const created = await createMcpToken({ data: { name } });
      setTokens((prev) => [created, ...prev]);
      setCreatedToken(created.token);
      setName("");
      toast.success(t.account.mcpCreated);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setCreating(false);
    }
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      toast.success(t.account.mcpCopied);
    } catch {
      toast.error(t.errors.generic);
    }
  }

  async function revoke(id: string) {
    try {
      await revokeMcpToken({ data: { id } });
      setTokens((prev) => prev.filter((token) => token.id !== id));
      toast.success(t.account.mcpRevoked);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    }
  }

  return (
    <section className="mt-6 space-y-4 rounded-2xl border bg-card p-6">
      <div className="flex items-center gap-3">
        <KeyRound className="h-5 w-5 shrink-0 text-muted-foreground" />
        <h2 className="font-semibold">{t.account.mcpSection}</h2>
      </div>
      <p className="text-sm text-muted-foreground">{t.account.mcpHint}</p>
      <p className="text-sm">
        <span className="text-muted-foreground">{t.account.mcpEndpoint}: </span>
        <code className="break-all rounded-md bg-secondary px-2 py-1 text-xs">{endpoint}</code>
      </p>

      {createdToken ? (
        <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-4">
          <p className="text-xs font-medium text-muted-foreground">{t.account.mcpTokenWarning}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-background px-3 py-2 text-xs">
              {createdToken}
            </code>
            <button
              type="button"
              onClick={() => copy(createdToken)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-secondary px-3 py-2 text-xs font-semibold hover:bg-muted"
            >
              <Copy className="h-3.5 w-3.5" />
              {t.account.mcpCopy}
            </button>
          </div>
        </div>
      ) : null}

      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.account.mcpNamePlaceholder}
          maxLength={60}
          className={`${field} min-w-0 flex-1`}
        />
        <button disabled={creating} className={button}>
          {creating ? t.account.mcpCreating : t.account.mcpCreate}
        </button>
      </form>

      {tokens.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.account.mcpEmpty}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {tokens.map((token) => (
            <li key={token.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{token.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {token.last_used_at
                    ? `${t.account.mcpLastUsed}: ${new Date(token.last_used_at).toLocaleDateString()}`
                    : t.account.mcpNeverUsed}
                </span>
              </span>
              <button
                type="button"
                onClick={() => revoke(token.id)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-secondary px-3 py-2 text-xs font-semibold hover:bg-muted"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t.account.mcpRevoke}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
