import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, MessageSquare, Plus, Slash, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ThemeToggle } from "@/components/ThemeToggle";
import { normalizeCommand, parseFlow, uid, type CommandBlock, type Flow } from "@/lib/flow";

export const Route = createFileRoute("/_authenticated/bots/$id")({
  head: () => ({
    meta: [
      { title: "Редактор бота — BotForge" },
      { name: "description", content: "Визуальный редактор сценария бота для Telegram и Discord." },
      { property: "og:title", content: "Редактор бота — BotForge" },
      { property: "og:description", content: "Собирайте команды и сообщения бота из блоков." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Editor,
});

function Editor() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const bot = useQuery({
    queryKey: ["bot", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("bots").select("*").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });

  const [flow, setFlow] = useState<Flow>({ commands: [] });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    if (bot.data) setFlow(parseFlow(bot.data.flow));
  }, [bot.data]);

  function update(fn: (f: Flow) => Flow) {
    setFlow((f) => fn(structuredClone(f)));
    setDirty(true);
  }
  const updateCmd = (cid: string, fn: (c: CommandBlock) => void) =>
    update((f) => {
      const c = f.commands.find((x) => x.id === cid);
      if (c) fn(c);
      return f;
    });

  function addCommand() {
    const c: CommandBlock = {
      id: uid(),
      name: flow.commands.length === 0 ? "start" : "",
      description: "",
      blocks: [{ id: uid(), type: "message", text: "" }],
    };
    update((f) => ({ commands: [...f.commands, c] }));
    setPreviewId(c.id);
  }

  async function save() {
    const names = flow.commands.map((c) => c.name);
    if (names.some((n) => !n)) return toast.error("У каждой команды должно быть название");
    if (new Set(names).size !== names.length) return toast.error("Названия команд повторяются");
    setSaving(true);
    const { error } = await supabase.from("bots").update({ flow }).eq("id", id);
    setSaving(false);
    if (error) return toast.error(error.message);
    setDirty(false);
    toast.success("Сохранено");
    qc.invalidateQueries({ queryKey: ["bot", id] });
  }

  if (bot.isLoading) return <p className="p-10 text-muted-foreground">Загрузка…</p>;
  if (bot.error || !bot.data)
    return (
      <div className="p-10">
        <p>Бот не найден.</p>
        <Link to="/dashboard" className="text-primary">← К списку ботов</Link>
      </div>
    );

  const preview = flow.commands.find((c) => c.id === previewId) ?? flow.commands[0];
  const isDiscord = bot.data.platform === "discord";
  const field = "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="flex items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">← Боты</Link>
            <div>
              <p className="font-semibold">{bot.data.name}</p>
              <p className="text-xs text-muted-foreground">{isDiscord ? "Discord" : "Telegram"} · черновик</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <button onClick={save} disabled={saving || !dirty}
              className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
              {saving ? "Сохраняю…" : dirty ? "Сохранить" : "Сохранено"}
            </button>
          </div>
        </div>
      </header>

      <div className="grid flex-1 lg:grid-cols-[220px_1fr_340px]">
        <aside className="border-b p-5 lg:border-r lg:border-b-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Блоки</p>
          <button onClick={addCommand} className="mt-3 flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm hover:border-primary">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Slash className="h-4 w-4" /></span>
            Команда
          </button>
          <div className="mt-2 flex items-center gap-3 rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground"><MessageSquare className="h-4 w-4" /></span>
            Сообщение
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Сообщения добавляются внутрь команды кнопкой «+ Сообщение».</p>
        </aside>

        <main className="bg-glow overflow-auto p-6">
          {flow.commands.length === 0 && (
            <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              Добавьте первую команду из панели «Блоки».
            </div>
          )}
          <div className="mx-auto flex max-w-xl flex-col gap-6">
            {flow.commands.map((c, ci) => (
              <div key={c.id} onClick={() => setPreviewId(c.id)}
                className={`rounded-2xl border bg-card p-4 shadow-sm ${preview?.id === c.id ? "border-primary" : ""}`}>
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Slash className="h-4 w-4" /></span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Команда</span>
                  <div className="ml-auto flex gap-1">
                    <IconBtn label="Выше" disabled={ci === 0} onClick={() => update((f) => { [f.commands[ci - 1], f.commands[ci]] = [f.commands[ci], f.commands[ci - 1]]; return f; })}><ArrowUp className="h-4 w-4" /></IconBtn>
                    <IconBtn label="Ниже" disabled={ci === flow.commands.length - 1} onClick={() => update((f) => { [f.commands[ci + 1], f.commands[ci]] = [f.commands[ci], f.commands[ci + 1]]; return f; })}><ArrowDown className="h-4 w-4" /></IconBtn>
                    <IconBtn label="Удалить команду" onClick={() => update((f) => ({ commands: f.commands.filter((x) => x.id !== c.id) }))}><Trash2 className="h-4 w-4" /></IconBtn>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
                    <span className="text-muted-foreground">/</span>
                    <input value={c.name} placeholder="start" className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                      onChange={(e) => updateCmd(c.id, (x) => { x.name = normalizeCommand(e.target.value); })} />
                  </div>
                  <input value={c.description} placeholder="Описание (необязательно)" className={field}
                    onChange={(e) => updateCmd(c.id, (x) => { x.description = e.target.value; })} />
                </div>

                <div className="ml-4 mt-4 space-y-3 border-l-2 border-dashed pl-5">
                  {c.blocks.map((b, bi) => (
                    <div key={b.id} className="rounded-xl border bg-background p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-foreground"><MessageSquare className="h-3.5 w-3.5" /></span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Отправить сообщение</span>
                        <div className="ml-auto flex gap-1">
                          <IconBtn label="Выше" disabled={bi === 0} onClick={() => updateCmd(c.id, (x) => { [x.blocks[bi - 1], x.blocks[bi]] = [x.blocks[bi], x.blocks[bi - 1]]; })}><ArrowUp className="h-3.5 w-3.5" /></IconBtn>
                          <IconBtn label="Ниже" disabled={bi === c.blocks.length - 1} onClick={() => updateCmd(c.id, (x) => { [x.blocks[bi + 1], x.blocks[bi]] = [x.blocks[bi], x.blocks[bi + 1]]; })}><ArrowDown className="h-3.5 w-3.5" /></IconBtn>
                          <IconBtn label="Удалить сообщение" onClick={() => updateCmd(c.id, (x) => { x.blocks = x.blocks.filter((y) => y.id !== b.id); })}><Trash2 className="h-3.5 w-3.5" /></IconBtn>
                        </div>
                      </div>
                      <textarea value={b.text} rows={2} placeholder="Текст сообщения"
                        className="mt-2 w-full resize-y rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-primary"
                        onChange={(e) => updateCmd(c.id, (x) => { const y = x.blocks.find((z) => z.id === b.id); if (y) y.text = e.target.value; })} />
                    </div>
                  ))}
                  <button onClick={() => updateCmd(c.id, (x) => { x.blocks.push({ id: uid(), type: "message", text: "" }); })}
                    className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-primary hover:bg-secondary">
                    <Plus className="h-4 w-4" /> Сообщение
                  </button>
                </div>
              </div>
            ))}
            {flow.commands.length > 0 && (
              <button onClick={addCommand} className="flex items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground hover:border-primary hover:text-foreground">
                <Plus className="h-4 w-4" /> Команда
              </button>
            )}
          </div>
        </main>

        <aside className="border-t p-5 lg:border-t-0 lg:border-l">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Предпросмотр</p>
          <div className="mt-3 rounded-2xl border bg-card p-4">
            <div className="flex items-center gap-3 border-b pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{bot.data.name[0]?.toUpperCase()}</div>
              <div><p className="text-sm font-semibold">{bot.data.name}</p><p className="text-xs text-muted-foreground">бот</p></div>
            </div>
            <div className="min-h-48 space-y-2 py-4 text-sm">
              {!preview && <p className="text-center text-muted-foreground">Нет команд</p>}
              {preview && (
                <>
                  <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">/{preview.name || "…"}</p>
                  {preview.blocks.map((b) => (
                    <p key={b.id} className="w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2">
                      {b.text || <span className="text-muted-foreground">Пустое сообщение</span>}
                    </p>
                  ))}
                </>
              )}
            </div>
          </div>
          {flow.commands.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {flow.commands.map((c) => (
                <button key={c.id} onClick={() => setPreviewId(c.id)}
                  className={`rounded-full border px-3 py-1 text-xs ${preview?.id === c.id ? "border-primary text-primary" : "text-muted-foreground"}`}>
                  /{c.name || "…"}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function IconBtn({ children, label, onClick, disabled }: { children: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30">
      {children}
    </button>
  );
}
