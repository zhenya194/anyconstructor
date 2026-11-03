import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Мои боты — BotForge" },
      { name: "description", content: "Личный кабинет BotForge: ваши Telegram-боты и их статус." },
      { property: "og:title", content: "Личный кабинет — BotForge" },
      { property: "og:description", content: "Управляйте своими Telegram-ботами." },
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
  const [username, setUsername] = useState("");

  const profile = useQuery({
    queryKey: ["profile", user.id],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
      return data;
    },
  });

  const bots = useQuery({
    queryKey: ["bots", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("bots").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("bots").insert({
        user_id: user.id, name: name.trim(), username: username.trim().replace(/^@/, "") || null,
      });
      if (error) throw error;
    },
    onSuccess: () => { setName(""); setUsername(""); toast.success("Бот создан"); qc.invalidateQueries({ queryKey: ["bots"] }); },
    onError: (e) => toast.error(e.message),
  });

  const toggle = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { error } = await supabase.from("bots").update({ is_active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bots"] }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("bots").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Бот удалён"); qc.invalidateQueries({ queryKey: ["bots"] }); },
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) create.mutate();
  }

  const list = bots.data ?? [];
  const active = list.filter((b) => b.is_active).length;
  const displayName = profile.data?.display_name || user.email;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-display text-xl font-bold">Bot<span className="text-primary">Forge</span></Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
            <button onClick={signOut} className="rounded-full bg-secondary px-4 py-2 font-semibold hover:bg-muted">Выйти</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-bold">Привет, {displayName}!</h1>
        <p className="mt-2 text-muted-foreground">Здесь ваши боты и их статус.</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[["Всего ботов", list.length], ["Активных", active], ["На паузе", list.length - active]].map(([l, v]) => (
            <div key={l} className="rounded-2xl border bg-card p-6">
              <p className="text-sm text-muted-foreground">{l}</p>
              <p className="mt-2 font-display text-4xl font-bold">{v}</p>
            </div>
          ))}
        </div>

        <form onSubmit={submit} className="mt-10 flex flex-col gap-3 rounded-2xl border bg-card p-6 md:flex-row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название бота" required
            className="flex-1 rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary" />
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@username (необязательно)"
            className="flex-1 rounded-xl border bg-background px-4 py-3 text-sm outline-none focus:border-primary" />
          <button disabled={create.isPending} className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50">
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
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5">
              <div className="flex items-center gap-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                  {b.name[0]?.toUpperCase()}
                </div>
                <div>
                  <p className="font-semibold">{b.name}</p>
                  <p className="text-sm text-muted-foreground">{b.username ? `@${b.username}` : "без username"}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${b.is_active ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground"}`}>
                  {b.is_active ? "Работает" : "На паузе"}
                </span>
                <button onClick={() => toggle.mutate({ id: b.id, is_active: !b.is_active })} className="rounded-full border px-4 py-1.5 text-sm hover:bg-secondary">
                  {b.is_active ? "Остановить" : "Запустить"}
                </button>
                <button onClick={() => remove.mutate(b.id)} className="rounded-full px-3 py-1.5 text-sm text-destructive hover:bg-secondary">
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
