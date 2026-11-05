import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/auth-errors";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Новый пароль — BotForge" },
      { name: "description", content: "Задайте новый пароль для аккаунта BotForge." },
      { property: "og:title", content: "Новый пароль — BotForge" },
      { property: "og:description", content: "Сброс пароля в BotForge." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setHasSession(!!data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      setHasSession(!!session);
      setChecking(false);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      toast.error(authErrorMessage(error));
      return;
    }
    toast.success("Пароль обновлён");
    navigate({ to: "/dashboard" });
  }

  const field = "w-full rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary";

  return (
    <div className="bg-glow flex min-h-screen items-center justify-center px-4">
      {checking ? (
        <p className="text-muted-foreground">Загрузка…</p>
      ) : !hasSession ? (
        <div className="w-full max-w-md space-y-4 rounded-3xl border bg-card p-8 text-center">
          <h1 className="text-2xl font-bold">Ссылка недействительна</h1>
          <p className="text-sm text-muted-foreground">
            Ссылка для сброса пароля устарела или уже использована. Запросите новую на странице входа.
          </p>
          <Link to="/auth" className="inline-block rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90">
            К странице входа
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-3xl border bg-card p-8">
          <h1 className="text-2xl font-bold">Новый пароль</h1>
          <input type="password" required minLength={6} placeholder="Новый пароль" value={password}
            onChange={(e) => setPassword(e.target.value)} className={field} />
          <button disabled={busy} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">
            Сохранить
          </button>
        </form>
      )}
    </div>
  );
}
