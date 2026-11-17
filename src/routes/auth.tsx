import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { getSessionUser, requestPasswordReset, signIn, signUp } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";
import { localizeServerError, useTranslation, type Locale } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "reset";

function AuthPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const { t, setLocale } = useTranslation();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);

  useEffect(() => {
    getSessionUser().then((user) => {
      if (user) {
        if (user.locale) setLocale(user.locale as Locale);
        navigate({ to: "/dashboard", replace: true });
      }
    });
  }, [navigate, setLocale]);

  function openReset() {
    setMode("reset");
    setResetToken(null);
    setResetRequested(false);
  }

  function backToSignIn() {
    setMode("signin");
    setResetToken(null);
    setResetRequested(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "reset") {
        const result = await requestPasswordReset({ data: { email } });
        setResetToken(result.token);
        setResetRequested(true);
        return;
      }
      if (mode === "signin") {
        const user = await signIn({ data: { email, password } });
        if (user.locale) setLocale(user.locale as Locale);
        toast.success(t.auth.welcomeBack);
      } else {
        await signUp({ data: { email, password, name } });
        toast.success(t.auth.accountCreated);
      }
      await router.invalidate();
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setBusy(false);
    }
  }

  const title =
    mode === "signin" ? t.auth.signIn : mode === "signup" ? t.auth.signUp : t.auth.resetTitle;
  const input =
    "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";

  return (
    <div className="bg-glow flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-3xl border bg-card p-8 shadow-2xl">
        <div className="flex items-center justify-between">
          <Link to="/" className="font-display text-xl font-bold">
            Bot<span className="text-primary">Forge</span>
          </Link>
          <ThemeToggle />
        </div>
        <h1 className="mt-6 text-2xl font-bold">{title}</h1>
        {mode === "reset" && (
          <p className="mt-2 text-sm text-muted-foreground">{t.auth.resetHint}</p>
        )}

        {mode === "reset" && resetRequested ? (
          <div className="mt-6 space-y-3 rounded-2xl border bg-secondary/40 p-4">
            {/*
              The API never returns the reset token in production (the link is
              delivered to the in-app mailbox). A token only appears here when
              DEV_RETURN_RESET_TOKEN=1 is set for local development.
            */}
            <p className="font-semibold">
              {resetToken ? t.auth.resetLinkCreated : t.auth.resetIfExists}
            </p>
            {resetToken && (
              <>
                <p className="text-sm text-muted-foreground">{t.auth.resetLinkHint}</p>
                <Link
                  to="/reset-password/$token"
                  params={{ token: resetToken }}
                  className="block w-full rounded-xl bg-primary px-4 py-3 text-center font-semibold text-primary-foreground hover:opacity-90"
                >
                  {t.auth.openResetLink}
                </Link>
              </>
            )}
            <button type="button" onClick={backToSignIn} className="text-sm text-primary">
              {t.auth.backToSignIn}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-3">
            {mode === "signup" && (
              <input
                className={input}
                placeholder={t.auth.namePlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
            <input
              className={input}
              type="email"
              required
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {mode !== "reset" && (
              <input
                className={input}
                type="password"
                required
                minLength={6}
                placeholder={t.auth.passwordPlaceholder}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
            {mode === "signin" && (
              <button
                type="button"
                onClick={openReset}
                className="text-sm text-primary hover:underline"
              >
                {t.auth.forgotPassword}
              </button>
            )}
            <button
              disabled={busy}
              className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy
                ? t.auth.wait
                : mode === "signin"
                  ? t.auth.signInBtn
                  : mode === "signup"
                    ? t.auth.signUpBtn
                    : t.auth.sendResetLink}
            </button>
          </form>
        )}

        {!resetRequested && (
          <div className="mt-6 space-y-2 text-center text-sm text-muted-foreground">
            {mode === "signin" && (
              <p>
                {t.auth.noAccount}{" "}
                <button className="text-primary" onClick={() => setMode("signup")}>
                  {t.auth.signUpBtn}
                </button>
              </p>
            )}
            {mode === "signup" && (
              <p>
                {t.auth.hasAccount}{" "}
                <button className="text-primary" onClick={() => setMode("signin")}>
                  {t.auth.signInBtn}
                </button>
              </p>
            )}
            {mode === "reset" && (
              <p>
                <button className="text-primary" onClick={backToSignIn}>
                  {t.auth.backToSignIn}
                </button>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
