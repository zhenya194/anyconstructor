import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { getSessionUser, signIn, signUp } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useTranslation, type Locale } from "@/lib/i18n";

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

type Mode = "signin" | "signup";

function AuthPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const { t, setLocale } = useTranslation();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSessionUser().then((user) => {
      if (user) {
        if (user.locale) setLocale(user.locale as Locale);
        navigate({ to: "/dashboard", replace: true });
      }
    });
  }, [navigate, setLocale]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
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
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "signin" ? t.auth.signIn : t.auth.signUp;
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
          <input
            className={input}
            type="password"
            required
            minLength={6}
            placeholder={t.auth.passwordPlaceholder}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            disabled={busy}
            className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {busy ? t.auth.wait : mode === "signin" ? t.auth.signInBtn : t.auth.signUpBtn}
          </button>
        </form>

        <div className="mt-6 space-y-2 text-center text-sm text-muted-foreground">
          {mode === "signin" ? (
            <p>
              {t.auth.noAccount}{" "}
              <button className="text-primary" onClick={() => setMode("signup")}>
                {t.auth.signUpBtn}
              </button>
            </p>
          ) : (
            <p>
              {t.auth.hasAccount}{" "}
              <button className="text-primary" onClick={() => setMode("signin")}>
                {t.auth.signInBtn}
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
