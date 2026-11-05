import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Clock, GripVertical, Image, LayoutGrid, MessageSquare, Plus, Slash, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  clampDelay, newBlock, normalizeCommand, parseFlow, swap, uid,
  type Block, type BlockType, type CommandBlock, type Flow,
} from "@/lib/flow";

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

const BLOCKS: { type: BlockType; label: string; icon: ReactNode }[] = [
  { type: "message", label: "Сообщение", icon: <MessageSquare className="h-4 w-4" /> },
  { type: "buttons", label: "Сообщение с кнопками", icon: <LayoutGrid className="h-4 w-4" /> },
  { type: "image", label: "Картинка", icon: <Image className="h-4 w-4" /> },
  { type: "delay", label: "Пауза", icon: <Clock className="h-4 w-4" /> },
];
const meta = (t: BlockType) => BLOCKS.find((b) => b.type === t)!;
const DND = "application/x-botforge";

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
  const [selId, setSelId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  useEffect(() => {
    if (bot.data) setFlow(parseFlow(bot.data.flow));
  }, [bot.data]);

  function update(fn: (f: Flow) => Flow | void) {
    setFlow((f) => {
      const c = structuredClone(f);
      return fn(c) ?? c;
    });
    setDirty(true);
  }
  const updateCmd = (cid: string, fn: (c: CommandBlock) => void) =>
    update((f) => { const c = f.commands.find((x) => x.id === cid); if (c) fn(c); });
  const updateBlock = (cid: string, bid: string, fn: (b: Block) => void) =>
    updateCmd(cid, (c) => { const b = c.blocks.find((x) => x.id === bid); if (b) fn(b); });

  function addCommand() {
    const c: CommandBlock = { id: uid(), name: flow.commands.length === 0 ? "start" : "", description: "", blocks: [] };
    update((f) => { f.commands.push(c); });
    setSelId(c.id);
  }

  function addBlock(type: BlockType, cid?: string | null) {
    const target = cid ?? selId ?? flow.commands[flow.commands.length - 1]?.id;
    if (!target) { toast.error("Сначала добавьте команду"); return; }
    updateCmd(target, (c) => { c.blocks.push(newBlock(type)); });
    setSelId(target);
  }

  // Drag payload: "new:<type>" from the palette, "move:<cmdId>:<blockId>" for existing blocks.
  function onDropToCommand(e: DragEvent, cid: string, index?: number) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    const data = e.dataTransfer.getData(DND);
    if (data.startsWith("new:")) {
      const type = data.slice(4) as BlockType;
      if (type === ("command" as BlockType)) { addCommand(); return; }
      updateCmd(cid, (c) => { c.blocks.splice(index ?? c.blocks.length, 0, newBlock(type)); });
    } else if (data.startsWith("move:")) {
      const [, fromCid, bid] = data.split(":");
      update((f) => {
        const from = f.commands.find((x) => x.id === fromCid);
        const to = f.commands.find((x) => x.id === cid);
        if (!from || !to) return;
        const i = from.blocks.findIndex((b) => b.id === bid);
        if (i < 0) return;
        const [b] = from.blocks.splice(i, 1);
        let at = index ?? to.blocks.length;
        if (from === to && i < at) at--;
        to.blocks.splice(at, 0, b!);
      });
    }
    setSelId(cid);
  }

  async function save() {
    const names = flow.commands.map((c) => c.name);
    if (names.some((n) => !n)) { toast.error("У каждой команды должно быть название"); return; }
    if (new Set(names).size !== names.length) { toast.error("Названия команд повторяются"); return; }
    setSaving(true);
    const { error } = await supabase.from("bots").update({ flow }).eq("id", id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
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

  const preview = flow.commands.find((c) => c.id === selId) ?? flow.commands[0];
  const isDiscord = bot.data.platform === "discord";
  const field = "w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-primary";

  function renderBody(c: CommandBlock, b: Block) {
    switch (b.type) {
      case "message":
        return <textarea value={b.text} rows={2} placeholder="Текст сообщения" className={`${field} resize-y`}
          onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "message") x.text = e.target.value; })} />;
      case "buttons":
        return (
          <div className="space-y-2">
            <textarea value={b.text} rows={2} placeholder="Текст над кнопками" className={`${field} resize-y`}
              onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "buttons") x.text = e.target.value; })} />
            <div className="flex flex-wrap gap-2">
              {b.buttons.map((label, i) => (
                <div key={i} className="flex items-center rounded-lg border bg-card pr-1 focus-within:border-primary">
                  <input value={label} className="w-28 bg-transparent px-2 py-1.5 text-sm outline-none"
                    onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "buttons") x.buttons[i] = e.target.value; })} />
                  <IconBtn label="Убрать кнопку" onClick={() => updateBlock(c.id, b.id, (x) => { if (x.type === "buttons") x.buttons.splice(i, 1); })}><X className="h-3.5 w-3.5" /></IconBtn>
                </div>
              ))}
              {b.buttons.length < 8 && (
                <button type="button" onClick={() => updateBlock(c.id, b.id, (x) => { if (x.type === "buttons") x.buttons.push(`Кнопка ${x.buttons.length + 1}`); })}
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary">+ Кнопка</button>
              )}
            </div>
          </div>
        );
      case "image":
        return (
          <div className="space-y-2">
            <input value={b.url} placeholder="Ссылка на картинку (https://…)" className={field}
              onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "image") x.url = e.target.value; })} />
            <input value={b.caption} placeholder="Подпись (необязательно)" className={field}
              onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "image") x.caption = e.target.value; })} />
          </div>
        );
      case "delay":
        return (
          <label className="flex items-center gap-2 text-sm">
            Подождать
            <input type="number" min={1} max={60} value={b.seconds} className="w-20 rounded-lg border bg-card px-2 py-1.5 outline-none focus:border-primary"
              onChange={(e) => updateBlock(c.id, b.id, (x) => { if (x.type === "delay") x.seconds = clampDelay(Number(e.target.value)); })} />
            сек.
          </label>
        );
    }
  }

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

      <div className="grid flex-1 lg:grid-cols-[240px_1fr_340px]">
        <aside className="border-b p-5 lg:border-r lg:border-b-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Блоки</p>
          <p className="mt-1 text-xs text-muted-foreground">Перетащите блок в команду или нажмите на него.</p>
          <div className="mt-3 space-y-2">
            <PaletteItem payload="new:command" icon={<Slash className="h-4 w-4" />} label="Команда" primary onClick={addCommand} />
            {BLOCKS.map((b) => (
              <PaletteItem key={b.type} payload={`new:${b.type}`} icon={b.icon} label={b.label} onClick={() => addBlock(b.type)} />
            ))}
          </div>
        </aside>

        <main className="bg-glow overflow-auto p-6"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { if (e.dataTransfer.getData(DND) === "new:command") { e.preventDefault(); addCommand(); } }}>
          {flow.commands.length === 0 && (
            <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              Перетащите сюда блок «Команда» или нажмите на него слева.
            </div>
          )}
          <div className="mx-auto flex max-w-xl flex-col gap-6">
            {flow.commands.map((c, ci) => (
              <div key={c.id} onClick={() => setSelId(c.id)}
                onDragOver={(e) => { e.preventDefault(); setOverId(c.id); }}
                onDragLeave={() => setOverId((o) => (o === c.id ? null : o))}
                onDrop={(e) => onDropToCommand(e, c.id)}
                className={`rounded-2xl border bg-card p-4 shadow-sm transition ${preview?.id === c.id ? "border-primary" : ""} ${overId === c.id ? "ring-2 ring-primary" : ""}`}>
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Slash className="h-4 w-4" /></span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Команда</span>
                  <div className="ml-auto flex gap-1">
                    <IconBtn label="Выше" disabled={ci === 0} onClick={() => update((f) => swap(f.commands, ci, ci - 1))}><ArrowUp className="h-4 w-4" /></IconBtn>
                    <IconBtn label="Ниже" disabled={ci === flow.commands.length - 1} onClick={() => update((f) => swap(f.commands, ci, ci + 1))}><ArrowDown className="h-4 w-4" /></IconBtn>
                    <IconBtn label="Удалить команду" onClick={() => update((f) => { f.commands = f.commands.filter((x) => x.id !== c.id); })}><Trash2 className="h-4 w-4" /></IconBtn>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
                    <span className="text-muted-foreground">/</span>
                    <input value={c.name} placeholder="start" className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                      onChange={(e) => updateCmd(c.id, (x) => { x.name = normalizeCommand(e.target.value); })} />
                  </div>
                  <input value={c.description} placeholder="Описание (необязательно)" className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                    onChange={(e) => updateCmd(c.id, (x) => { x.description = e.target.value; })} />
                </div>

                <div className="ml-4 mt-4 space-y-3 border-l-2 border-dashed pl-5">
                  {c.blocks.length === 0 && (
                    <div className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">Перетащите сюда блоки</div>
                  )}
                  {c.blocks.map((b, bi) => (
                    <div key={b.id} draggable
                      onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData(DND, `move:${c.id}:${b.id}`); }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => onDropToCommand(e, c.id, bi)}
                      className="rounded-xl border bg-background p-3">
                      <div className="flex items-center gap-2">
                        <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" />
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-foreground">{meta(b.type).icon}</span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{meta(b.type).label}</span>
                        <div className="ml-auto flex gap-1">
                          <IconBtn label="Выше" disabled={bi === 0} onClick={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi - 1))}><ArrowUp className="h-3.5 w-3.5" /></IconBtn>
                          <IconBtn label="Ниже" disabled={bi === c.blocks.length - 1} onClick={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi + 1))}><ArrowDown className="h-3.5 w-3.5" /></IconBtn>
                          <IconBtn label="Удалить блок" onClick={() => updateCmd(c.id, (x) => { x.blocks = x.blocks.filter((y) => y.id !== b.id); })}><Trash2 className="h-3.5 w-3.5" /></IconBtn>
                        </div>
                      </div>
                      <div className="mt-2">{renderBody(c, b)}</div>
                    </div>
                  ))}
                  <button onClick={(e) => { e.stopPropagation(); addBlock("message", c.id); }}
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
                  {preview.blocks.map((b) => <PreviewBlock key={b.id} b={b} />)}
                </>
              )}
            </div>
          </div>
          {flow.commands.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {flow.commands.map((c) => (
                <button key={c.id} onClick={() => setSelId(c.id)}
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

function PreviewBlock({ b }: { b: Block }) {
  const bubble = "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  const empty = <span className="text-muted-foreground">Пустое сообщение</span>;
  switch (b.type) {
    case "message":
      return <p className={bubble}>{b.text || empty}</p>;
    case "buttons":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <div className="grid grid-cols-2 gap-1">
            {b.buttons.map((l, i) => <span key={i} className="truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-xs text-primary">{l || "…"}</span>)}
          </div>
        </div>
      );
    case "image":
      return (
        <div className={`${bubble} p-1`}>
          {b.url ? <img src={b.url} alt={b.caption || "Картинка"} className="max-h-48 rounded-xl object-cover" />
            : <div className="flex h-24 w-40 items-center justify-center rounded-xl bg-secondary text-muted-foreground"><Image className="h-6 w-6" /></div>}
          {b.caption && <p className="px-2 pt-1">{b.caption}</p>}
        </div>
      );
    case "delay":
      return <p className="text-center text-xs text-muted-foreground">⏱ пауза {b.seconds} сек.</p>;
  }
}

function PaletteItem({ payload, icon, label, onClick, primary }: { payload: string; icon: ReactNode; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button type="button" draggable onClick={onClick}
      onDragStart={(e) => e.dataTransfer.setData(DND, payload)}
      className="flex w-full cursor-grab items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm hover:border-primary active:cursor-grabbing">
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${primary ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground"}`}>{icon}</span>
      {label}
    </button>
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
