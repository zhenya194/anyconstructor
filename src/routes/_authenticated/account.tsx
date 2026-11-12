import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { signOut, updateDisplayName, updatePassword } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "Настройки аккаунта — BotForge" },
      { name: "description", content: "Имя, пароль и другие настройки аккаунта BotForge." },
      { property: "og:title", content: "Настройки аккаунта — BotForge" },
      {
        property: "og:description",
        content: "Управление аккаунтом в конструкторе ботов BotForge.",
      },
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
  const [name, setName] = useState(user.display_name ?? "");
  const [password, setPassword] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function submitName(e: FormEvent) {
    e.preventDefault();
    setSavingName(true);
    try {
      await updateDisplayName({ data: { name } });
      await router.invalidate();
      toast.success("Имя сохранено");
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
      toast.success("Пароль обновлён");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPassword(false);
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
            ← Боты
          </Link>
          <div className="flex items-center gap-4">
            <ThemeToggle />
            <button
              onClick={signOutUser}
              className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold hover:bg-muted"
            >
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-bold">Настройки аккаунта</h1>
        <p className="mt-2 text-muted-foreground">{user.email}</p>

        <form onSubmit={submitName} className="mt-8 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">Имя</h2>
          <p className="text-sm text-muted-foreground">
            Используется в приветствии и подписи аккаунта.
          </p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Как вас зовут"
            maxLength={64}
            className={field}
          />
          <button disabled={savingName} className={button}>
            {savingName ? "Сохраняю…" : "Сохранить имя"}
          </button>
        </form>

        <form onSubmit={submitPassword} className="mt-6 space-y-3 rounded-2xl border bg-card p-6">
          <h2 className="font-semibold">Пароль</h2>
          <p className="text-sm text-muted-foreground">Новый пароль от 6 символов.</p>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Новый пароль"
            className={field}
          />
          <button disabled={savingPassword} className={button}>
            {savingPassword ? "Сохраняю…" : "Обновить пароль"}
          </button>
        </form>
      </main>
    </div>
  );
}
