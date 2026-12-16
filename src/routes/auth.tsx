import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  confirmEmailCode,
  getSessionUser,
  requestPasswordReset,
  resendEmailCode,
  signIn,
  signUp,
  type AuthChallenge,
} from "@/lib/auth";
import { normalizeVerificationCode } from "@/lib/verification-code";
import { ThemeToggle } from "@/components/ThemeToggle";
import { localizeServerError, useTranslation, type Locale } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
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
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);
  // Step two of sign-in/sign-up: the emailed confirmation code.
  const [challenge, setChallenge] = useState<AuthChallenge | null>(null);
  const [challengeKind, setChallengeKind] = useState<"signin" | "signup">("signin");
  const [code, setCode] = useState("");

  useEffect(() => {
    getSessionUser()
      .then((user) => {
        if (user) {
          if (user.locale) setLocale(user.locale as Locale);
          navigate({ to: "/dashboard", replace: true });
        }
      })
      .catch(() => {
        // Session probe failed (offline / server error): stay on the auth page.
      });
  }, [navigate, setLocale]);

  function openReset() {
    setMode("reset");
    setResetToken(null);
    setResetRequested(false);
    setChallenge(null);
    setCode("");
  }

  function backToSignIn() {
    setMode("signin");
    setResetToken(null);
    setResetRequested(false);
    setChallenge(null);
    setCode("");
    setPassword("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    // The checkbox is `required`, but implicit submits and scripting can bypass
    // native validation; never send consent the user did not give.
    if (mode === "signup" && !agreed) return;
    setBusy(true);
    try {
      if (mode === "reset") {
        const result = await requestPasswordReset({ data: { email } });
        setResetToken(result.token);
        setResetRequested(true);
        return;
      }
      if (mode === "signin") {
        const next = await signIn({ data: { email, password } });
        setChallengeKind("signin");
        setChallenge(next);
      } else {
        const next = await signUp({ data: { email, password, name, agree: agreed } });
        setChallengeKind("signup");
        setChallenge(next);
      }
      // No session yet: the account is only entered once the code is confirmed.
      setCode("");
      setPassword("");
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    setBusy(true);
    try {
      const user = await confirmEmailCode({
        data: { challengeId: challenge.challengeId, code },
      });
      if (user.locale) setLocale(user.locale as Locale);
      toast.success(challengeKind === "signin" ? t.auth.welcomeBack : t.auth.accountCreated);
      await router.invalidate();
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (!challenge || busy) return;
    setBusy(true);
    try {
      const result = await resendEmailCode({
        data: { challengeId: challenge.challengeId },
      });
      setChallenge({ ...challenge, devCode: result.devCode });
      setCode("");
      toast.success(t.auth.resendSent);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setBusy(false);
    }
  }

  const title = challenge
    ? t.auth.verifyTitle
    : mode === "signin"
      ? t.auth.signIn
      : mode === "signup"
        ? t.auth.signUp
        : t.auth.resetTitle;
  const input =
    "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";

  return (
    <div className="bg-glow flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-3xl border bg-card p-8 shadow-2xl">
        <div className="flex items-center justify-between">
          <Link to="/" className="font-display text-xl font-bold">
            Any<span className="text-primary">Constructor</span>
          </Link>
          <ThemeToggle />
        </div>
        <h1 className="mt-6 text-2xl font-bold">{title}</h1>
        {mode === "reset" && (
          <p className="mt-2 text-sm text-muted-foreground">{t.auth.resetHint}</p>
        )}

        {challenge ? (
          <form onSubmit={verifyCode} className="mt-6 space-y-3">
            <p className="text-sm text-muted-foreground">{t.auth.verifyHint}</p>
            <p className="text-sm font-semibold">{challenge.email}</p>
            <label className="block text-sm font-medium" htmlFor="verify-code">
              {t.auth.verifyCodeLabel}
            </label>
            <input
              id="verify-code"
              className={`${input} text-center text-lg uppercase tracking-[0.4em]`}
              value={code}
              onChange={(e) => setCode(normalizeVerificationCode(e.target.value))}
              maxLength={6}
              autoComplete="one-time-code"
              autoFocus
              required
            />
            {challenge.devCode && (
              <p className="rounded-xl border bg-secondary/40 p-3 text-sm text-muted-foreground">
                {t.auth.devCodeNote(challenge.devCode)}
              </p>
            )}
            <button
              disabled={busy || code.length < 6}
              className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? t.auth.wait : t.auth.verifyBtn}
            </button>
            <div className="flex items-center justify-between text-sm">
              <button type="button" onClick={resendCode} disabled={busy} className="text-primary">
                {t.auth.resendCode}
              </button>
              <button type="button" onClick={backToSignIn} className="text-muted-foreground">
                {t.auth.changeEmail}
              </button>
            </div>
          </form>
        ) : mode === "reset" && resetRequested ? (
          <div className="mt-6 space-y-3 rounded-2xl border bg-secondary/40 p-4">
            {/*
              The API never returns the reset token in production (the link is
              emailed). A token only appears here when DEV_RETURN_RESET_TOKEN=1
              is set for local development.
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
            {mode === "signup" && (
              <label className="flex items-start gap-2.5 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  required
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span>
                  {t.auth.consentLead ? `${t.auth.consentLead} ` : ""}
                  <Link
                    to="/terms"
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary hover:underline"
                  >
                    {t.auth.consentTerms}
                  </Link>
                  {` ${t.auth.consentConjunction} `}
                  <Link
                    to="/privacy"
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary hover:underline"
                  >
                    {t.auth.consentPrivacy}
                  </Link>
                  {t.auth.consentSuffix ? ` ${t.auth.consentSuffix}` : ""}
                </span>
              </label>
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
              disabled={busy || (mode === "signup" && !agreed)}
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

        {!resetRequested && !challenge && (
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
