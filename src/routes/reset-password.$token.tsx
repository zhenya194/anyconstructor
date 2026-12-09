import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { checkPasswordReset, resetPassword } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";
import { localizeServerError, useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password/$token")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

type Status = "checking" | "valid" | "invalid" | "done";

function ResetPasswordPage() {
  const { token } = Route.useParams();
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    checkPasswordReset({ data: { token } })
      .then((result) => {
        if (alive) setStatus(result.valid ? "valid" : "invalid");
      })
      .catch(() => {
        if (alive) setStatus("invalid");
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password !== repeat) {
      toast.error(t.auth.resetMismatch);
      return;
    }
    setBusy(true);
    try {
      await resetPassword({ data: { token, password } });
      setStatus("done");
      toast.success(t.auth.resetSuccessTitle);
    } catch (err) {
      toast.error(localizeServerError(err, t));
      // A burnt or expired link must stop looking usable.
      const check = await checkPasswordReset({ data: { token } }).catch(() => ({ valid: false }));
      if (!check.valid) setStatus("invalid");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";
  const primary =
    "block w-full rounded-xl bg-primary px-4 py-3 text-center font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";

  return (
    <div className="bg-glow flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-3xl border bg-card p-8 shadow-2xl">
        <div className="flex items-center justify-between">
          <Link to="/" className="font-display text-xl font-bold">
            Any<span className="text-primary">Constructor</span>
          </Link>
          <ThemeToggle />
        </div>

        {status === "checking" && (
          <p className="mt-6 text-muted-foreground">{t.auth.resetChecking}</p>
        )}

        {status === "invalid" && (
          <>
            <div className="mt-6 flex items-center gap-3">
              <ShieldAlert className="h-6 w-6 shrink-0 text-destructive" />
              <h1 className="text-2xl font-bold">{t.auth.resetInvalidTitle}</h1>
            </div>
            <p className="mt-3 text-muted-foreground">{t.auth.resetInvalidHint}</p>
            <Link to="/auth" className={`${primary} mt-6`}>
              {t.auth.backToSignIn}
            </Link>
          </>
        )}

        {status === "done" && (
          <>
            <div className="mt-6 flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 shrink-0 text-green-500" />
              <h1 className="text-2xl font-bold">{t.auth.resetSuccessTitle}</h1>
            </div>
            <p className="mt-3 text-muted-foreground">{t.auth.resetSuccessHint}</p>
            <Link to="/auth" className={`${primary} mt-6`}>
              {t.auth.resetGoSignIn}
            </Link>
          </>
        )}

        {status === "valid" && (
          <>
            <h1 className="mt-6 text-2xl font-bold">{t.auth.resetTitle}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t.auth.resetPageSubtitle}</p>
            <form onSubmit={submit} className="mt-6 space-y-3">
              <label className="block text-sm font-medium" htmlFor="reset-password">
                {t.auth.resetPasswordLabel}
              </label>
              <input
                id="reset-password"
                className={input}
                type="password"
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <label className="block text-sm font-medium" htmlFor="reset-password-repeat">
                {t.auth.resetRepeatLabel}
              </label>
              <input
                id="reset-password-repeat"
                className={input}
                type="password"
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
              <button disabled={busy} className={primary}>
                {busy ? t.account.saving : t.auth.resetSubmit}
              </button>
            </form>
            <p className="mt-4 text-center text-sm">
              <Link to="/auth" className="text-primary">
                {t.auth.backToSignIn}
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
