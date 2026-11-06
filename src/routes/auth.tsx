import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { authErrorMessage } from "@/lib/auth-errors";
import { demoConfirmEmail, demoSignUp } from "@/lib/demo-signup";
import { ThemeToggle } from "@/components/ThemeToggle";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Вход и регистрация — BotForge" },
      {
        name: "description",
        content:
          "Войдите в BotForge или создайте аккаунт, чтобы собирать ботов для Telegram и Discord.",
      },
      { property: "og:title", content: "Вход — BotForge" },
      {
        property: "og:description",
        content: "Войдите или зарегистрируйтесь в конструкторе ботов для Telegram и Discord.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot";

/**
 * Temporary demo sign-up: anything without "@" becomes "<value>@gmail.com" —
 * Supabase rejects placeholder domains like demo.test ("cannot receive email").
 */
function normalizeEmail(value: string): string {
  const v = value.trim();
  return v.includes("@") ? v : `${v}@gmail.com`;
}

function fakeAccount() {
  const n = Math.random().toString(36).slice(2, 8);
  return { name: `Тестовый ${n}`, email: `user-${n}@gmail.com`, password: `pass-${n}` };
}

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipEmailConfirm, setSkipEmailConfirm] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard", replace: true });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) navigate({ to: "/dashboard", replace: true });
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (!skipEmailConfirm || !/email not confirmed/i.test(error.message)) throw error;
          // Unconfirmed account: confirm it server-side (admin API), then retry.
          const res = await demoConfirmEmail({ data: { email } });
          if (!res.ok) throw error;
          const retry = await supabase.auth.signInWithPassword({ email, password });
          if (retry.error) throw retry.error;
        }
      } else if (mode === "signup") {
        // Temporary: fictional data, no email confirmation needed.
        const signupEmail = normalizeEmail(email);
        const { data, error } = await supabase.auth.signUp({
          email: signupEmail,
          password,
          options: { data: { display_name: name } },
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Аккаунт создан — добро пожаловать!");
        } else {
          // No session yet: either the address is already registered, or email confirmation is on.
          const existing = await supabase.auth.signInWithPassword({
            email: signupEmail,
            password,
          });
          if (!existing.error) {
            toast.success("Аккаунт создан — добро пожаловать!");
          } else if (skipEmailConfirm) {
            // Confirm the account server-side (admin API), then sign in.
            const res = await demoSignUp({ data: { email: signupEmail, password, name } });
            if (res.ok) {
              const { error: signInError } = await supabase.auth.signInWithPassword({
                email: signupEmail,
                password,
              });
              if (signInError) throw signInError;
              toast.success("Аккаунт создан — добро пожаловать!");
            } else if (res.error.includes("SUPABASE_SERVICE_ROLE_KEY")) {
              toast.success("Проверьте почту — мы отправили ссылку для подтверждения.");
              setMode("signin");
            } else {
              throw new Error(res.error);
            }
          } else if (/email not confirmed/i.test(existing.error.message)) {
            toast.success("Проверьте почту — мы отправили ссылку для подтверждения.");
            setMode("signin");
          } else {
            throw existing.error;
          }
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + "/reset-password",
        });
        if (error) throw error;
        toast.success("Ссылка для сброса пароля отправлена на почту.");
        setMode("signin");
      }
    } catch (err) {
      toast.error(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function oauth(provider: "google") {
    const res = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin + "/auth",
    });
    if (res.error) toast.error("Не удалось войти");
  }

  const title =
    mode === "signin" ? "Вход в аккаунт" : mode === "signup" ? "Создать аккаунт" : "Сброс пароля";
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

        {mode !== "forgot" && (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => oauth("google")}
              className="w-full rounded-xl border px-4 py-3 text-sm font-semibold hover:bg-secondary"
            >
              Продолжить с Google
            </button>
            <div className="flex items-center gap-3 py-2 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              или
              <span className="h-px flex-1 bg-border" />
            </div>
          </div>
        )}

        <form onSubmit={submit} className="space-y-3">
          {mode === "signup" && (
            <input
              className={input}
              placeholder="Имя (можно вымышленное)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          <input
            className={input}
            type={mode === "signup" ? "text" : "email"}
            required
            placeholder={mode === "signup" ? "Email (можно вымышленный)" : "Email"}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {mode !== "forgot" && (
            <input
              className={input}
              type="password"
              required
              minLength={6}
              placeholder="Пароль"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          {mode !== "forgot" && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={skipEmailConfirm}
                onChange={(e) => setSkipEmailConfirm(e.target.checked)}
                className="accent-primary"
              />
              Без подтверждения почты
            </label>
          )}
          {mode === "signup" && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
              <span>Подойдут любые вымышленные данные — без подтверждения почты.</span>
              <button
                type="button"
                onClick={() => {
                  const f = fakeAccount();
                  setName(f.name);
                  setEmail(f.email);
                  setPassword(f.password);
                }}
                className="shrink-0 rounded-lg border px-2 py-1 font-semibold text-primary"
              >
                Заполнить
              </button>
            </div>
          )}
          <button
            disabled={busy}
            className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {busy
              ? "Подождите…"
              : mode === "signin"
                ? "Войти"
                : mode === "signup"
                  ? "Зарегистрироваться"
                  : "Отправить ссылку"}
          </button>
        </form>

        <div className="mt-6 space-y-2 text-center text-sm text-muted-foreground">
          {mode === "signin" && (
            <>
              <button className="hover:text-foreground" onClick={() => setMode("forgot")}>
                Забыли пароль?
              </button>
              <p>
                Нет аккаунта?{" "}
                <button className="text-primary" onClick={() => setMode("signup")}>
                  Зарегистрироваться
                </button>
              </p>
            </>
          )}
          {mode !== "signin" && (
            <p>
              Уже есть аккаунт?{" "}
              <button className="text-primary" onClick={() => setMode("signin")}>
                Войти
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
