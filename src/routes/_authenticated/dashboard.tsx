import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { signOut } from "@/lib/auth";
import { createBot, deleteBot, listBots } from "@/lib/bots";
import { ThemeToggle } from "@/components/ThemeToggle";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Мои боты — BotForge" },
      {
        name: "description",
        content: "Личный кабинет BotForge: ваши боты для Telegram и Discord.",
      },
      { property: "og:title", content: "Личный кабинет — BotForge" },
      { property: "og:description", content: "Управляйте ботами для Telegram и Discord." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<"telegram" | "discord">("telegram");

  const bots = useQuery({
    queryKey: ["bots"],
    queryFn: () => listBots(),
  });

  const create = useMutation({
    mutationFn: async () => {
      await createBot({ data: { name: name.trim(), platform } });
    },
    onSuccess: () => {
      setName("");
      toast.success("Бот создан");
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await deleteBot({ data: { id } });
    },
    onSuccess: () => {
      toast.success("Бот удалён");
      qc.invalidateQueries({ queryKey: ["bots"] });
    },
  });

  async function signOutUser() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) create.mutate();
  }

  const list = bots.data ?? [];
  const tg = list.filter((b) => b.platform === "telegram").length;
  const displayName = user.display_name || user.email;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">
            Bot<span className="text-primary">Forge</span>
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
            <ThemeToggle />
            <Link
              to="/account"
              className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted"
            >
              Настройки
            </Link>
            <button
              onClick={signOutUser}
              className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted"
            >
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-bold">Привет, {displayName}!</h1>
        <p className="mt-2 text-muted-foreground">Здесь ваши боты для Telegram и Discord.</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[
            ["Всего ботов", list.length],
            ["Telegram", tg],
            ["Discord", list.length - tg],
          ].map(([l, v]) => (
            <div key={l} className="rounded-2xl border bg-card p-6">
              <p className="text-sm text-muted-foreground">{l}</p>
              <p className="mt-2 font-display text-4xl font-bold">{v}</p>
            </div>
          ))}
        </div>

        <form
          onSubmit={submit}
          className="mt-10 flex flex-col gap-3 rounded-2xl border bg-card p-6 md:flex-row"
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название бота"
            required
            className="flex-1 rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary"
          />
          <div className="flex rounded-xl border p-1">
            {(["telegram", "discord"] as const).map((p) => (
              <button
                type="button"
                key={p}
                onClick={() => setPlatform(p)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${platform === p ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                {p === "telegram" ? "Telegram" : "Discord"}
              </button>
            ))}
          </div>
          <button
            disabled={create.isPending}
            className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
          >
            Создать бота
          </button>
        </form>

        <div className="mt-6 space-y-3">
          {bots.isLoading && <p className="text-muted-foreground">Загрузка…</p>}
          {!bots.isLoading && list.length === 0 && (
            <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              Пока нет ботов. Создайте первого выше.
            </div>
          )}
          {list.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"
            >
              <div className="flex items-center gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                  {b.name[0]?.toUpperCase()}
                </div>
                <div>
                  <Link
                    to="/bots/$id"
                    params={{ id: b.id }}
                    className="font-semibold hover:text-primary"
                  >
                    {b.name}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {b.platform === "discord" ? "Discord" : "Telegram"} · черновик
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  to="/bots/$id"
                  params={{ id: b.id }}
                  className="rounded-full border px-4 py-1.5 text-sm hover:bg-secondary"
                >
                  Редактор
                </Link>
                <button
                  onClick={() => remove.mutate(b.id)}
                  className="rounded-full px-3 py-1.5 text-sm text-destructive hover:bg-secondary"
                >
                  Удалить
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
