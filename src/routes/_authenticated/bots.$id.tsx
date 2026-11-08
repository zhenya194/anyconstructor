import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  CornerDownRight,
  Download,
  GripVertical,
  Keyboard,
  KeyboardOff,
  LayoutGrid,
  Link2,
  Menu,
  MessageCircle,
  MessageCircleQuestion,
  MessageSquare,
  Plus,
  ShieldCheck,
  Slash,
  SmilePlus,
  Trash2,
  Trophy,
  UserCheck,
  Vote,
  Webhook,
  X,
} from "lucide-react";
import { downloadBotCode, getBot, saveBotFlow, type CodeStyle } from "@/lib/bots";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  blockContainsId,
  clampDelay,
  clampPollOptionCount,
  clampQuizCorrect,
  extractBlockDeep,
  findBlockDeep,
  ADMIN_PERMISSIONS,
  isInitBlock,
  isInitBlockType,
  MAX_ADMINS,
  MAX_KB_ROW_BUTTONS,
  MAX_KB_ROWS,
  MAX_POLL_OPTIONS,
  MAX_TRIGGER_TEXT,
  MIN_POLL_OPTIONS,
  newBlock,
  newInitBlock,
  normalizeCommand,
  normalizeUserId,
  normalizeVariableName,
  parseFlow,
  REACTION_EMOJIS,
  swap,
  uid,
  type Block,
  type BlockType,
  type CommandBlock,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type InlineButtonKind,
  type TriggerKind,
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

type BlockGroup = "message" | "keyboard" | "more";

/** Standalone init blocks: bot-level settings outside commands (the «Инициализация» section). */
const INIT_META: { type: InitBlockType; label: string; icon: ReactNode }[] = [
  {
    type: "admin",
    label: "Администратор",
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    type: "commands_menu",
    label: "Команды в меню",
    icon: <Menu className="h-4 w-4" />,
  },
];

const BLOCK_META: { type: BlockType; label: string; icon: ReactNode; group: BlockGroup }[] = [
  {
    type: "admin_if",
    label: "Если админ",
    icon: <UserCheck className="h-4 w-4" />,
    group: "more",
  },
  {
    type: "message",
    label: "Сообщение",
    icon: <MessageSquare className="h-4 w-4" />,
    group: "message",
  },
  {
    type: "buttons",
    label: "Инлайн-кнопки",
    icon: <LayoutGrid className="h-4 w-4" />,
    group: "message",
  },
  {
    type: "reply_keyboard",
    label: "Клавиатура (под вводом)",
    icon: <Keyboard className="h-4 w-4" />,
    group: "keyboard",
  },
  {
    type: "remove_keyboard",
    label: "Скрыть клавиатуру",
    icon: <KeyboardOff className="h-4 w-4" />,
    group: "keyboard",
  },
  { type: "poll", label: "Опрос", icon: <Vote className="h-4 w-4" />, group: "more" },
  { type: "quiz", label: "Викторина", icon: <Trophy className="h-4 w-4" />, group: "more" },
  {
    type: "reaction",
    label: "Реакция на сообщение",
    icon: <SmilePlus className="h-4 w-4" />,
    group: "more",
  },
  {
    type: "ask",
    label: "Спросить и сохранить",
    icon: <MessageCircleQuestion className="h-4 w-4" />,
    group: "more",
  },
  {
    type: "http_request",
    label: "HTTP-запрос",
    icon: <Webhook className="h-4 w-4" />,
    group: "more",
  },
  {
    type: "goto",
    label: "Переход к команде",
    icon: <CornerDownRight className="h-4 w-4" />,
    group: "more",
  },
  { type: "delay", label: "Пауза", icon: <Clock className="h-4 w-4" />, group: "more" },
];

const BLOCK_GROUP_LABELS: Record<BlockGroup, string> = {
  message: "Сообщение",
  keyboard: "Клавиатуры",
  more: "Ещё",
};

const TRIGGER_META: { trigger: TriggerKind; label: string; icon: ReactNode; hint: string }[] = [
  { trigger: "command", label: "Команда", icon: <Slash className="h-4 w-4" />, hint: "start" },
  {
    trigger: "message",
    label: "Реакция на сообщение",
    icon: <MessageCircle className="h-4 w-4" />,
    hint: "Текст сообщения пользователя",
  },
];

const blockMeta = (b: Block | InitBlock) =>
  BLOCK_META.find((m) => m.type === b.type) ?? INIT_META.find((m) => m.type === b.type)!;
const triggerMeta = (t: TriggerKind) => TRIGGER_META.find((m) => m.trigger === t)!;
const DND = "application/x-botforge";
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.5;

/** Blocks save/download when a command is unnamed or names repeat. */
function flowProblem(flow: Flow): string | null {
  const names = flow.commands.map((c) => c.name.trim());
  if (names.some((n) => !n)) return "У команды должно быть название, у реакции — текст сообщения";
  if (new Set(names).size !== names.length) return "Названия команд и тексты реакций повторяются";
  return null;
}

/** Where a dropped payload lands: the init section, a command's block list, or a nested «Если админ» list. */
type DropTarget = { kind: "init" } | { kind: "cmd"; cid: string; parentId: string | null };

function Editor() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const bot = useQuery({
    queryKey: ["bot", id],
    queryFn: () => getBot({ data: { id } }),
  });

  const [flow, setFlow] = useState<Flow>({ commands: [], init: [] });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  // Canvas camera: wheel zooms toward the cursor, holding the wheel (middle-drag) pans.
  const viewportRef = useRef<HTMLElement>(null);
  const panRef = useRef<{ id: number; fromX: number; fromY: number; x: number; y: number } | null>(
    null,
  );
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });

  // Re-runs when the editor canvas mounts (it renders only after the bot loads).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const scale = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.0015)),
        );
        return {
          scale,
          x: mx - ((mx - v.x) / v.scale) * scale,
          y: my - ((my - v.y) / v.scale) * scale,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bot.data]);

  function startPan(e: ReactPointerEvent<HTMLElement>) {
    // Left button never moves the view; panning is done by holding the mouse wheel.
    if (e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: view.x, y: view.y };
  }

  function movePan(e: ReactPointerEvent<HTMLElement>) {
    const p = panRef.current;
    if (!p || p.id !== e.pointerId) return;
    setView((v) => ({ ...v, x: p.x + e.clientX - p.fromX, y: p.y + e.clientY - p.fromY }));
  }

  function endPan(e: ReactPointerEvent<HTMLElement>) {
    if (panRef.current?.id === e.pointerId) panRef.current = null;
  }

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
    update((f) => {
      const c = f.commands.find((x) => x.id === cid);
      if (c) fn(c);
    });
  // Deep find so blocks nested inside «Если админ» update the same way as top-level ones.
  const updateBlock = (cid: string, bid: string, fn: (b: Block) => void) =>
    updateCmd(cid, (c) => {
      const b = findBlockDeep(c.blocks, bid);
      if (b) fn(b);
    });
  const updateInit = (bid: string, fn: (b: InitBlock) => void) =>
    update((f) => {
      const b = f.init.find((x) => x.id === bid);
      if (b) fn(b);
    });

  function addTrigger(trigger: TriggerKind) {
    const c: CommandBlock = {
      id: uid(),
      trigger,
      name: trigger === "command" && flow.commands.length === 0 ? "start" : "",
      description: "",
      blocks: [],
    };
    update((f) => {
      f.commands.push(c);
    });
    setSelId(c.id);
  }

  function addBlock(type: BlockType, opts?: { cid?: string | null; parentId?: string | null }) {
    const target = opts?.cid ?? selId ?? flow.commands[flow.commands.length - 1]?.id;
    if (!target) {
      toast.error("Сначала добавьте команду");
      return;
    }
    if (opts?.parentId) {
      updateBlock(target, opts.parentId, (x) => {
        if (x.type === "admin_if") x.blocks.push(newBlock(type));
      });
    } else {
      updateCmd(target, (c) => {
        c.blocks.push(newBlock(type));
      });
    }
    setSelId(target);
  }

  function addInit(type: InitBlockType, index?: number) {
    update((f) => {
      f.init.splice(index ?? f.init.length, 0, newInitBlock(type));
    });
  }

  // Drag payloads: "new:<type>" from the palette, "move:<cmdId>:<blockId>" and "moveinit:<blockId>" for existing blocks.
  function applyDrop(data: string, target: DropTarget, index?: number) {
    const parts = data.split(":");
    if (parts[0] === "new") {
      const type = parts[1]!;
      if (type === "command" || type === "message_trigger") {
        addTrigger(type === "command" ? "command" : "message");
        return;
      }
      if (isInitBlockType(type)) {
        addInit(type, target.kind === "init" ? index : undefined);
        return;
      }
      if (target.kind === "init") {
        toast.error("Этот блок добавляется в команду");
        return;
      }
      const block = newBlock(type as BlockType);
      if (target.parentId) {
        updateBlock(target.cid, target.parentId, (x) => {
          if (x.type === "admin_if") x.blocks.splice(index ?? x.blocks.length, 0, block);
        });
      } else {
        updateCmd(target.cid, (c) => {
          c.blocks.splice(index ?? c.blocks.length, 0, block);
        });
      }
      return;
    }
    if (parts[0] === "move") {
      const fromCid = parts[1]!;
      const bid = parts[2]!;
      if (target.kind === "init") {
        toast.error("В «Инициализацию» можно добавить только блоки инициализации");
        return;
      }
      update((f) => {
        const from = f.commands.find((x) => x.id === fromCid);
        const to = f.commands.find((x) => x.id === target.cid);
        if (!from || !to) return;
        const moving = findBlockDeep(from.blocks, bid);
        if (!moving) return;
        // A block cannot be dropped into its own nested list.
        if (target.parentId && blockContainsId(moving, target.parentId)) return;
        const list: Block[] | null = target.parentId
          ? (() => {
              const p = findBlockDeep(to.blocks, target.parentId!);
              return p && p.type === "admin_if" ? p.blocks : null;
            })()
          : to.blocks;
        const res = extractBlockDeep(from.blocks, bid);
        if (!res) return;
        if (!list) {
          res.list.splice(res.index, 0, res.block);
          return;
        }
        let at = index ?? list.length;
        if (index !== undefined && res.list === list && res.index < at) at--;
        list.splice(at, 0, res.block);
      });
      return;
    }
    if (parts[0] === "moveinit") {
      const bid = parts[1]!;
      if (target.kind !== "init") {
        toast.error("Блок инициализации нельзя добавить в команду");
        return;
      }
      update((f) => {
        const i = f.init.findIndex((x) => x.id === bid);
        if (i < 0) return;
        const [b] = f.init.splice(i, 1);
        let at = index ?? f.init.length;
        if (index !== undefined && i < at) at--;
        f.init.splice(at, 0, b!);
      });
    }
  }

  function onDropToBlocks(
    e: DragEvent,
    target: { cid: string; parentId: string | null },
    index?: number,
  ) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    applyDrop(e.dataTransfer.getData(DND), { kind: "cmd", ...target }, index);
    setSelId(target.cid);
  }

  function onDropToInit(e: DragEvent, index?: number) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    applyDrop(e.dataTransfer.getData(DND), { kind: "init" }, index);
  }

  async function save() {
    const problem = flowProblem(flow);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      await saveBotFlow({ data: { id, flow } });
      setDirty(false);
      toast.success("Сохранено");
      qc.invalidateQueries({ queryKey: ["bot", id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function downloadCode(style: CodeStyle) {
    const problem = flowProblem(flow);
    if (problem) {
      toast.error(problem);
      return;
    }
    setDownloading(true);
    try {
      const { filename, content } = await downloadBotCode({ data: { id, flow, style } });
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  }

  if (bot.isLoading) return <p className="p-10 text-muted-foreground">Загрузка…</p>;
  if (bot.error || !bot.data)
    return (
      <div className="p-10">
        <p>Бот не найден.</p>
        <Link to="/dashboard" className="text-primary">
          ← К списку ботов
        </Link>
      </div>
    );

  const preview = flow.commands.find((c) => c.id === selId) ?? flow.commands[0];
  const isDiscord = bot.data.platform === "discord";
  const field =
    "w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-primary";

  // `cid` is null for init blocks; nested «Если админ» blocks share their command's cid.
  function renderBody(cid: string | null, b: Block | InitBlock) {
    const upd = (fn: (x: Block | InitBlock) => void) => {
      if (cid) updateBlock(cid, b.id, fn);
      else updateInit(b.id, fn);
    };
    const drop = (e: DragEvent, parentId: string | null, index?: number) => {
      if (cid) onDropToBlocks(e, { cid, parentId }, index);
    };
    switch (b.type) {
      case "admin":
        return (
          <div className="space-y-2">
            {b.admins.map((a, ai) => (
              <div
                key={ai}
                className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/[0.06] p-2"
              >
                <div className="flex items-center gap-1">
                  <input
                    value={a.userId}
                    placeholder="ID пользователя, напр. 123456789"
                    inputMode="numeric"
                    className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "admin")
                          x.admins[ai]!.userId = normalizeUserId(e.target.value);
                      })
                    }
                  />
                  <IconBtn
                    label="Убрать администратора"
                    onClick={() =>
                      upd((x) => {
                        if (x.type === "admin") x.admins.splice(ai, 1);
                      })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
                <div className="flex flex-wrap gap-1">
                  {ADMIN_PERMISSIONS.map((p) => {
                    const on = a.permissions.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() =>
                          upd((x) => {
                            if (x.type !== "admin") return;
                            const cur = x.admins[ai]!;
                            cur.permissions = on
                              ? cur.permissions.filter((k) => k !== p.key)
                              : [...cur.permissions, p.key];
                          })
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${
                          on
                            ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
                            : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {b.admins.length < MAX_ADMINS && (
              <button
                type="button"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "admin") x.admins.push({ userId: "", permissions: [] });
                  })
                }
                className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 dark:text-orange-400"
              >
                + Администратор
              </button>
            )}
            <p className="text-xs text-muted-foreground">
              Администраторы назначаются по ID пользователя — назначить можно до {MAX_ADMINS}.
            </p>
          </div>
        );
      case "admin_if":
        return (
          <div className="space-y-3">
            <div className="space-y-2">
              {b.blocks.length === 0 && (
                <div className="rounded-xl border border-dashed border-orange-500/40 p-3 text-center text-xs text-muted-foreground">
                  Перетащите сюда блоки для администратора
                </div>
              )}
              {b.blocks.map((inner, bi) => (
                <BlockCard
                  key={inner.id}
                  b={inner}
                  first={bi === 0}
                  last={bi === b.blocks.length - 1}
                  dragPayload={`move:${cid ?? ""}:${inner.id}`}
                  onDropAt={(e) => drop(e, b.id, bi)}
                  onUp={() =>
                    upd((x) => {
                      if (x.type === "admin_if") swap(x.blocks, bi, bi - 1);
                    })
                  }
                  onDown={() =>
                    upd((x) => {
                      if (x.type === "admin_if") swap(x.blocks, bi, bi + 1);
                    })
                  }
                  onDelete={() =>
                    upd((x) => {
                      if (x.type === "admin_if")
                        x.blocks = x.blocks.filter((y) => y.id !== inner.id);
                    })
                  }
                  body={renderBody(cid, inner)}
                />
              ))}
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2 rounded-lg border border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
                >
                  <Plus className="h-4 w-4" /> Блок{" "}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
                {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[]).map((g, gi) => (
                  <div key={g}>
                    {gi > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                    {BLOCK_META.filter((m) => m.group === g).map((m) => (
                      <DropdownMenuItem
                        key={m.type}
                        onClick={() =>
                          upd((x) => {
                            if (x.type === "admin_if") x.blocks.push(newBlock(m.type));
                          })
                        }
                      >
                        {m.icon}
                        {m.label}
                      </DropdownMenuItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <p className="text-xs text-muted-foreground">
              Блоки внутри выполняются, только если пользователь — администратор (см. блок
              «Администратор»). Остальные пропускают этот блок.
            </p>
          </div>
        );
      case "commands_menu": {
        const slash = flow.commands.filter((c) => c.trigger === "command");
        const chip = (on: boolean) =>
          `rounded-full border px-2.5 py-1 text-xs transition ${
            on
              ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
              : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
          }`;
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "commands_menu") x.all = true;
                  })
                }
                className={chip(b.all)}
              >
                Все команды
              </button>
              {slash.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type !== "commands_menu") return;
                      x.all = false;
                      x.commands = x.commands.includes(c.name)
                        ? x.commands.filter((n) => n !== c.name)
                        : [...x.commands, c.name];
                    })
                  }
                  className={chip(!b.all && b.commands.includes(c.name))}
                >
                  /{c.name || "…"}
                </button>
              ))}
            </div>
            {slash.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Сначала добавьте команды — они появятся в этом списке.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {b.all
                ? "В меню Telegram будут показаны все команды."
                : "В меню Telegram будут показаны только выбранные команды."}{" "}
              Описание команды берётся из её поля «Описание».
            </p>
          </div>
        );
      }
      case "message":
        return (
          <textarea
            value={b.text}
            rows={2}
            placeholder="Текст сообщения"
            className={`${field} resize-y`}
            onChange={(e) =>
              upd((x) => {
                if (x.type === "message") x.text = e.target.value;
              })
            }
          />
        );
      case "buttons":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Текст над кнопками"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "buttons") x.text = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.buttons.map((btn, i) => (
                <div key={i} className="space-y-1 rounded-lg border bg-card p-2">
                  <div className="flex items-center gap-1">
                    <input
                      value={btn.label}
                      placeholder="Текст кнопки"
                      className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
                      onChange={(e) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.label = e.target.value;
                        })
                      }
                    />
                    <IconBtn
                      label="Убрать кнопку"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons.splice(i, 1);
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  </div>
                  <div className="flex items-center gap-1">
                    <Select
                      value={btn.kind}
                      onValueChange={(v) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.kind = v as InlineButtonKind;
                        })
                      }
                    >
                      <SelectTrigger className="w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="callback">Ответ боту</SelectItem>
                        <SelectItem value="url">Ссылка</SelectItem>
                      </SelectContent>
                    </Select>
                    <input
                      value={btn.value}
                      placeholder={btn.kind === "url" ? "https://…" : "callback_data"}
                      className={`${field} text-xs`}
                      onChange={(e) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.value = e.target.value;
                        })
                      }
                    />
                  </div>
                </div>
              ))}
              {b.buttons.length < 8 && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "buttons")
                        x.buttons.push({
                          label: `Кнопка ${x.buttons.length + 1}`,
                          kind: "callback",
                          value: "",
                        });
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Кнопка
                </button>
              )}
            </div>
          </div>
        );
      case "reply_keyboard":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Сообщение, которое придёт вместе с клавиатурой"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "reply_keyboard") x.text = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.rows.map((row, ri) => (
                <div key={ri} className="rounded-lg border bg-card p-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {row.map((label, bi) => (
                      <div
                        key={bi}
                        className="flex items-center rounded-md border bg-background pr-1 focus-within:border-primary"
                      >
                        <input
                          value={label}
                          placeholder={`Кнопка ${bi + 1}`}
                          className="w-24 bg-transparent px-2 py-1.5 text-xs outline-none"
                          onChange={(e) =>
                            upd((x) => {
                              if (x.type === "reply_keyboard") x.rows[ri]![bi] = e.target.value;
                            })
                          }
                        />
                        <IconBtn
                          label="Убрать кнопку"
                          onClick={() =>
                            upd((x) => {
                              if (x.type === "reply_keyboard") x.rows[ri]!.splice(bi, 1);
                            })
                          }
                        >
                          <X className="h-3 w-3" />
                        </IconBtn>
                      </div>
                    ))}
                    {row.length < MAX_KB_ROW_BUTTONS && (
                      <button
                        type="button"
                        onClick={() =>
                          upd((x) => {
                            if (x.type === "reply_keyboard")
                              x.rows[ri]!.push(`Кнопка ${x.rows[ri]!.length + 1}`);
                          })
                        }
                        className="rounded-md border border-dashed px-2 py-1 text-xs text-primary"
                      >
                        + Кнопка
                      </button>
                    )}
                    {b.rows.length > 1 && (
                      <IconBtn
                        label="Убрать ряд"
                        onClick={() =>
                          upd((x) => {
                            if (x.type === "reply_keyboard") x.rows.splice(ri, 1);
                          })
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </IconBtn>
                    )}
                  </div>
                </div>
              ))}
              {b.rows.length < MAX_KB_ROWS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.rows.push(["Кнопка 1"]);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Ряд кнопок
                </button>
              )}
            </div>
            <input
              value={b.placeholder}
              placeholder="Подсказка в поле ввода (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "reply_keyboard") x.placeholder = e.target.value;
                })
              }
            />
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={b.resize}
                  className="accent-primary"
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.resize = e.target.checked;
                    })
                  }
                />
                Подогнать размер
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={b.oneTime}
                  className="accent-primary"
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.oneTime = e.target.checked;
                    })
                  }
                />
                Скрыть после нажатия
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Кнопки закрепляются под полем ввода (ReplyKeyboardMarkup), до {MAX_KB_ROW_BUTTONS} в
              ряду.
            </p>
          </div>
        );
      case "remove_keyboard":
        return (
          <div className="space-y-2">
            <input
              value={b.text}
              placeholder="Текст сообщения (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "remove_keyboard") x.text = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Скрывает закреплённую клавиатуру (ReplyKeyboardRemove).
            </p>
          </div>
        );
      case "poll":
        return (
          <div className="space-y-2">
            <input
              value={b.question}
              placeholder="Вопрос опроса"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "poll") x.question = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.options.map((opt, i) => (
                <div
                  key={i}
                  className="flex items-center rounded-lg border bg-card pr-1 focus-within:border-primary"
                >
                  <input
                    value={opt}
                    placeholder={`Вариант ${i + 1}`}
                    className="w-full bg-transparent px-3 py-1.5 text-sm outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "poll") x.options[i] = e.target.value;
                      })
                    }
                  />
                  {b.options.length > MIN_POLL_OPTIONS && (
                    <IconBtn
                      label="Убрать вариант"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "poll") x.options.splice(i, 1);
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  )}
                </div>
              ))}
              {b.options.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "poll")
                        x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Вариант
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Telegram: от {MIN_POLL_OPTIONS} до {MAX_POLL_OPTIONS} вариантов ответа.
            </p>
          </div>
        );
      case "quiz":
        return (
          <div className="space-y-2">
            <input
              value={b.question}
              placeholder="Вопрос викторины"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.question = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.options.map((opt, i) => (
                <div
                  key={i}
                  className="flex items-center gap-1 rounded-lg border bg-card pr-1 focus-within:border-primary"
                >
                  <input
                    type="radio"
                    name={`quiz-correct-${b.id}`}
                    checked={b.correct === i}
                    className="ml-2 accent-primary"
                    title="Верный ответ"
                    onChange={() =>
                      upd((x) => {
                        if (x.type === "quiz") x.correct = i;
                      })
                    }
                  />
                  <input
                    value={opt}
                    placeholder={`Вариант ${i + 1}`}
                    className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "quiz") x.options[i] = e.target.value;
                      })
                    }
                  />
                  {b.options.length > MIN_POLL_OPTIONS && (
                    <IconBtn
                      label="Убрать вариант"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "quiz") {
                            x.options.splice(i, 1);
                            x.correct = clampQuizCorrect(x.correct, x.options.length);
                          }
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  )}
                </div>
              ))}
              {b.options.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "quiz")
                        x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Вариант
                </button>
              )}
            </div>
            <input
              value={b.explanation}
              placeholder="Пояснение после ответа (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.explanation = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Викторина Telegram: один верный вариант, отмечен точкой слева.
            </p>
          </div>
        );
      case "reaction":
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              {REACTION_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reaction") x.emoji = e;
                    })
                  }
                  className={`h-9 w-9 rounded-lg border text-lg leading-none ${b.emoji === e ? "border-primary bg-primary/10" : "bg-card"}`}
                >
                  {e}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={b.big}
                className="accent-primary"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "reaction") x.big = e.target.checked;
                  })
                }
              />
              Крупная реакция
            </label>
            <p className="text-xs text-muted-foreground">
              Поставит реакцию на сообщение пользователя (setMessageReaction).
            </p>
          </div>
        );
      case "ask":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Вопрос пользователю"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "ask") x.text = e.target.value;
                })
              }
            />
            <input
              value={b.variable}
              placeholder="Имя переменной, напр. user_name"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "ask") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Спросит у пользователя и сохранит ответ в переменную (латиница, цифры, «_»).
            </p>
          </div>
        );
      case "http_request":
        return (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Select
                value={b.method}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "http_request") x.method = v === "POST" ? "POST" : "GET";
                  })
                }
              >
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GET">GET</SelectItem>
                  <SelectItem value="POST">POST</SelectItem>
                </SelectContent>
              </Select>
              <input
                value={b.url}
                placeholder="https://api.example.com/…"
                className={`${field} text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "http_request") x.url = e.target.value;
                  })
                }
              />
            </div>
            {b.method === "POST" && (
              <textarea
                value={b.body}
                rows={2}
                placeholder="Тело запроса (JSON, необязательно)"
                className={`${field} resize-y text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "http_request") x.body = e.target.value;
                  })
                }
              />
            )}
            <input
              value={b.variable}
              placeholder="Сохранить ответ в переменную (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "http_request") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Вызов внешнего API: тело ответа можно записать в переменную.
            </p>
          </div>
        );
      case "goto":
        return (
          <div className="space-y-2">
            <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
              <span className="text-muted-foreground">/</span>
              <input
                value={b.command}
                placeholder="имя_команды"
                maxLength={32}
                className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "goto") x.command = normalizeCommand(e.target.value);
                  })
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Продолжит выполнение блоков указанной команды.
            </p>
          </div>
        );
      case "delay":
        return (
          <label className="flex items-center gap-2 text-sm">
            Подождать
            <input
              type="number"
              min={1}
              max={60}
              value={b.seconds}
              className="w-20 rounded-lg border bg-card px-2 py-1.5 outline-none focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "delay") x.seconds = clampDelay(Number(e.target.value));
                })
              }
            />
            сек.
          </label>
        );
    }
  }

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      <header className="border-b">
        <div className="flex items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
              ← Боты
            </Link>
            <div>
              <p className="font-semibold">{bot.data.name}</p>
              <p className="text-xs text-muted-foreground">
                {isDiscord ? "Discord" : "Telegram"} · черновик
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            {isDiscord ? (
              <button
                type="button"
                disabled
                title="Скачать код пока доступен только для Telegram"
                className="rounded-full border px-5 py-2 text-sm font-semibold opacity-50"
              >
                Скачать код
              </button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={downloading}
                    className="flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {downloading ? "Готовлю…" : "Скачать код"}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Стиль кода</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => downloadCode("single")}>
                    Один файл (bot.py)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => downloadCode("multi")}>
                    Несколько файлов
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <button
              onClick={save}
              disabled={saving || !dirty}
              className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {saving ? "Сохраняю…" : dirty ? "Сохранить" : "Сохранено"}
            </button>
          </div>
        </div>
      </header>

      <div className="grid flex-1 lg:min-h-0 lg:grid-cols-[240px_1fr_340px] lg:grid-rows-[minmax(0,1fr)]">
        <aside className="min-h-0 overflow-y-auto border-b p-5 lg:border-r lg:border-b-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Блоки
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Перетащите блок в команду или нажмите на него.
          </p>
          <div className="mt-3 space-y-2">
            {TRIGGER_META.map((t) => (
              <PaletteItem
                key={t.trigger}
                payload={t.trigger === "command" ? "new:command" : "new:message_trigger"}
                icon={t.icon}
                label={t.label}
                primary
                onClick={() => addTrigger(t.trigger)}
              />
            ))}
            {INIT_META.map((m) => (
              <PaletteItem
                key={m.type}
                payload={`new:${m.type}`}
                icon={m.icon}
                label={m.label}
                accent
                onClick={() => addInit(m.type)}
              />
            ))}
            {BLOCK_META.map((b) => (
              <PaletteItem
                key={b.type}
                payload={`new:${b.type}`}
                icon={b.icon}
                label={b.label}
                onClick={() => addBlock(b.type)}
              />
            ))}
          </div>
        </aside>

        <main
          ref={viewportRef}
          className="bg-glow relative min-h-[70vh] overflow-hidden lg:min-h-0"
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const data = e.dataTransfer.getData(DND);
            if (data === "new:command" || data === "new:message_trigger") {
              e.preventDefault();
              addTrigger(data === "new:command" ? "command" : "message");
            }
          }}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(circle, var(--color-border) 1px, transparent 1px)",
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: `${32 * view.scale}px ${32 * view.scale}px`,
            }}
          />
          <div
            className="absolute left-0 top-0 p-6"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              transformOrigin: "0 0",
            }}
          >
            <div className="grid w-[1320px] cursor-default grid-cols-3 items-start gap-6">
              <section
                data-card
                className="rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                  Инициализация
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Общие настройки бота — работают без привязки к команде.
                </p>
                <div
                  className="mt-3 space-y-3"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => onDropToInit(e)}
                >
                  {flow.init.map((b, bi) => (
                    <BlockCard
                      key={b.id}
                      b={b}
                      first={bi === 0}
                      last={bi === flow.init.length - 1}
                      dragPayload={`moveinit:${b.id}`}
                      onDropAt={(e) => onDropToInit(e, bi)}
                      onUp={() => update((f) => swap(f.init, bi, bi - 1))}
                      onDown={() => update((f) => swap(f.init, bi, bi + 1))}
                      onDelete={() =>
                        update((f) => {
                          f.init = f.init.filter((x) => x.id !== b.id);
                        })
                      }
                      body={renderBody(null, b)}
                    />
                  ))}
                  {flow.init.length === 0 && (
                    <div className="rounded-xl border border-dashed border-orange-500/40 p-4 text-center text-sm text-muted-foreground">
                      Перетащите сюда «Администратора» или «Команды в меню» из списка слева.
                    </div>
                  )}
                </div>
                <div className="mt-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex items-center gap-2 rounded-lg border border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
                      >
                        <Plus className="h-4 w-4" /> Блок{" "}
                        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-60">
                      {INIT_META.map((m) => (
                        <DropdownMenuItem key={m.type} onClick={() => addInit(m.type)}>
                          {m.icon}
                          {m.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </section>
              {flow.commands.length === 0 && (
                <div
                  data-card
                  className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground"
                >
                  Перетащите сюда «Команду» или «Реакцию на сообщение» из списка слева.
                </div>
              )}
              {flow.commands.map((c, ci) => (
                <div
                  data-card
                  key={c.id}
                  onClick={() => setSelId(c.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverId(c.id);
                  }}
                  onDragLeave={() => setOverId((o) => (o === c.id ? null : o))}
                  onDrop={(e) => onDropToBlocks(e, { cid: c.id, parentId: null })}
                  className={`rounded-2xl border bg-card p-4 shadow-sm transition ${preview?.id === c.id ? "border-primary" : ""} ${overId === c.id ? "ring-2 ring-primary" : ""}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                      {triggerMeta(c.trigger).icon}
                    </span>
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {triggerMeta(c.trigger).label}
                    </span>
                    <div className="ml-auto flex gap-1">
                      <IconBtn
                        label="Выше"
                        disabled={ci === 0}
                        onClick={() => update((f) => swap(f.commands, ci, ci - 1))}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </IconBtn>
                      <IconBtn
                        label="Ниже"
                        disabled={ci === flow.commands.length - 1}
                        onClick={() => update((f) => swap(f.commands, ci, ci + 1))}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </IconBtn>
                      <IconBtn
                        label="Удалить"
                        onClick={() =>
                          update((f) => {
                            f.commands = f.commands.filter((x) => x.id !== c.id);
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </IconBtn>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
                      {c.trigger === "command" && <span className="text-muted-foreground">/</span>}
                      <input
                        value={c.name}
                        placeholder={triggerMeta(c.trigger).hint}
                        maxLength={c.trigger === "command" ? 32 : MAX_TRIGGER_TEXT}
                        className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                        onChange={(e) =>
                          updateCmd(c.id, (x) => {
                            x.name =
                              x.trigger === "command"
                                ? normalizeCommand(e.target.value)
                                : e.target.value;
                          })
                        }
                      />
                    </div>
                    <input
                      value={c.description}
                      placeholder="Описание (необязательно)"
                      className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                      onChange={(e) =>
                        updateCmd(c.id, (x) => {
                          x.description = e.target.value;
                        })
                      }
                    />
                  </div>

                  <div className="ml-4 mt-4 space-y-3 border-l-2 border-dashed pl-5">
                    {c.blocks.length === 0 && (
                      <div className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                        Перетащите сюда блоки
                      </div>
                    )}
                    {c.blocks.map((b, bi) => (
                      <BlockCard
                        key={b.id}
                        b={b}
                        first={bi === 0}
                        last={bi === c.blocks.length - 1}
                        dragPayload={`move:${c.id}:${b.id}`}
                        onDropAt={(e) => onDropToBlocks(e, { cid: c.id, parentId: null }, bi)}
                        onUp={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi - 1))}
                        onDown={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi + 1))}
                        onDelete={() =>
                          updateCmd(c.id, (x) => {
                            x.blocks = x.blocks.filter((y) => y.id !== b.id);
                          })
                        }
                        body={renderBody(c.id, b)}
                      />
                    ))}
                    <div className="flex flex-wrap items-center gap-2">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm hover:bg-secondary"
                          >
                            <Plus className="h-4 w-4" /> Блок{" "}
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          className="max-h-96 w-60 overflow-y-auto"
                        >
                          {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[]).map((g, gi) => (
                            <div key={g}>
                              {gi > 0 && <DropdownMenuSeparator />}
                              <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                              {BLOCK_META.filter((m) => m.group === g).map((m) => (
                                <DropdownMenuItem
                                  key={m.type}
                                  onClick={() => addBlock(m.type, { cid: c.id })}
                                >
                                  {m.icon}
                                  {m.label}
                                </DropdownMenuItem>
                              ))}
                            </div>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          addBlock("message", { cid: c.id });
                        }}
                        className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-primary hover:bg-secondary"
                      >
                        <Plus className="h-4 w-4" /> Сообщение
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {flow.commands.length > 0 &&
                TRIGGER_META.map((t) => (
                  <button
                    key={t.trigger}
                    data-card
                    onClick={() => addTrigger(t.trigger)}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground hover:border-primary hover:text-foreground"
                  >
                    <Plus className="h-4 w-4" /> {t.label}
                  </button>
                ))}
            </div>
          </div>
        </main>

        <aside className="min-h-0 overflow-y-auto border-t p-5 lg:border-t-0 lg:border-l">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Предпросмотр
          </p>
          {flow.init.length > 0 && (
            <div className="mt-3 space-y-2 rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                Инициализация
              </p>
              {flow.init.map((b) => (
                <PreviewBlock key={b.id} b={b} />
              ))}
            </div>
          )}
          <div className="mt-3 rounded-2xl border bg-card p-4">
            <div className="flex items-center gap-3 border-b pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                {bot.data.name[0]?.toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-semibold">{bot.data.name}</p>
                <p className="text-xs text-muted-foreground">бот</p>
              </div>
            </div>
            <div className="min-h-48 space-y-2 py-4 text-sm">
              {!preview && <p className="text-center text-muted-foreground">Нет команд</p>}
              {preview && (
                <>
                  <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
                    {preview.trigger === "command"
                      ? `/${preview.name || "…"}`
                      : preview.name || "…"}
                  </p>
                  {preview.blocks.map((b) => (
                    <PreviewBlock key={b.id} b={b} />
                  ))}
                </>
              )}
            </div>
          </div>
          {flow.commands.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {flow.commands.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelId(c.id)}
                  className={`rounded-full border px-3 py-1 text-xs ${preview?.id === c.id ? "border-primary text-primary" : "text-muted-foreground"}`}
                >
                  {c.trigger === "command" ? `/${c.name || "…"}` : `«${c.name || "…"}»`}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PreviewBlock({ b }: { b: Block | InitBlock }) {
  const bubble =
    "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  const empty = <span className="text-muted-foreground">Пустое сообщение</span>;
  switch (b.type) {
    case "admin":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Администраторы
          </p>
          {b.admins.map((a, i) => (
            <div key={i} className="text-xs">
              <p className="font-medium">{a.userId ? `ID ${a.userId}` : "ID не указан"}</p>
              <p className="text-[10px] text-muted-foreground">
                {a.permissions.length > 0
                  ? a.permissions
                      .map((k) => ADMIN_PERMISSIONS.find((p) => p.key === k)?.label)
                      .join(" · ")
                  : "права не выбраны"}
              </p>
            </div>
          ))}
        </div>
      );
    case "message":
      return <p className={bubble}>{b.text || empty}</p>;
    case "admin_if":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <UserCheck className="h-3.5 w-3.5" /> Если пользователь админ
          </p>
          <div className="space-y-2 border-l-2 border-dashed border-orange-500/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">Не-админ пропускает блок</p>
        </div>
      );
    case "commands_menu":
      return (
        <div className="max-w-[85%] space-y-1 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Menu className="h-3.5 w-3.5" /> Команды в меню
          </p>
          <p className="text-xs">
            {b.all
              ? "все команды"
              : b.commands.length > 0
                ? b.commands.map((n) => `/${n}`).join(" ")
                : "не выбраны"}
          </p>
        </div>
      );
    case "buttons":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <div className="grid grid-cols-2 gap-1">
            {b.buttons.map((btn, i) => (
              <span
                key={i}
                className="flex items-center justify-center gap-1 truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-xs text-primary"
              >
                {btn.kind === "url" && <Link2 className="h-3 w-3 shrink-0" />}
                {btn.label || "…"}
              </span>
            ))}
          </div>
        </div>
      );
    case "poll":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Опрос"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className="flex items-center gap-2 rounded-lg bg-secondary px-2 py-1.5 text-xs text-primary"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-primary" />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
        </div>
      );
    case "quiz":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Викторина"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${i === b.correct ? "bg-primary/15 text-foreground" : "bg-secondary text-primary"}`}
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border border-primary ${i === b.correct ? "bg-primary" : ""}`}
                />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
          {b.explanation && <p className="text-[10px] text-muted-foreground">{b.explanation}</p>}
        </div>
      );
    case "reaction":
      return (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={b.big ? "text-2xl" : "text-base"}>{b.emoji}</span> реакция на сообщение
          пользователя
        </p>
      );
    case "ask":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <MessageCircleQuestion className="h-3 w-3" /> сохранит ответ
            {b.variable ? ` в «${b.variable}»` : ""}
          </p>
        </div>
      );
    case "http_request":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Webhook className="h-3 w-3" /> {b.method} {b.url || "…"}
          {b.variable ? ` → «${b.variable}»` : ""}
        </p>
      );
    case "goto":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <CornerDownRight className="h-3 w-3" /> переход к /{b.command || "…"}
        </p>
      );
    case "delay":
      return <p className="text-center text-xs text-muted-foreground">⏱ пауза {b.seconds} сек.</p>;
    case "reply_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <div className="space-y-1 rounded-xl bg-secondary p-1.5">
            {b.rows.map((row, ri) => (
              <div key={ri} className="flex gap-1">
                {row.map((l, i) => (
                  <span
                    key={i}
                    className="flex-1 truncate rounded-lg bg-background px-2 py-1.5 text-center text-xs"
                  >
                    {l || "…"}
                  </span>
                ))}
              </div>
            ))}
            {b.placeholder && (
              <p className="px-2 pb-0.5 text-[10px] text-muted-foreground">{b.placeholder}</p>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Клавиатура под полем ввода{b.oneTime ? ", скроется после нажатия" : ""}
          </p>
        </div>
      );
    case "remove_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <KeyboardOff className="h-3 w-3" /> клавиатура скрыта
          </p>
        </div>
      );
  }
}

/** Shared card chrome for command blocks, nested «Если админ» blocks and init blocks. */
function BlockCard({
  b,
  first,
  last,
  dragPayload,
  onDropAt,
  onUp,
  onDown,
  onDelete,
  body,
}: {
  b: Block | InitBlock;
  first: boolean;
  last: boolean;
  dragPayload: string;
  onDropAt: (e: DragEvent) => void;
  onUp: () => void;
  onDown: () => void;
  onDelete: () => void;
  body: ReactNode;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData(DND, dragPayload);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => onDropAt(e)}
      className="rounded-xl border bg-background p-3"
    >
      <div className="flex items-center gap-2">
        <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" />
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-md ${
            isInitBlock(b)
              ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
              : "bg-accent text-accent-foreground"
          }`}
        >
          {blockMeta(b).icon}
        </span>
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {blockMeta(b).label}
        </span>
        <div className="ml-auto flex gap-1">
          <IconBtn label="Выше" disabled={first} onClick={onUp}>
            <ArrowUp className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Ниже" disabled={last} onClick={onDown}>
            <ArrowDown className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Удалить блок" onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </div>
      <div className="mt-2">{body}</div>
    </div>
  );
}

function PaletteItem({
  payload,
  icon,
  label,
  onClick,
  primary,
  accent,
}: {
  payload: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      draggable
      onClick={onClick}
      onDragStart={(e) => e.dataTransfer.setData(DND, payload)}
      className={`flex w-full cursor-grab items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm active:cursor-grabbing ${
        accent ? "border-orange-500/40 hover:border-orange-500" : "hover:border-primary"
      }`}
    >
      <span
        className={`flex h-8 w-8 items-center justify-center rounded-lg ${
          primary
            ? "bg-primary text-primary-foreground"
            : accent
              ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
              : "bg-accent text-accent-foreground"
        }`}
      >
        {icon}
      </span>
      {label}
    </button>
  );
}

function IconBtn({
  children,
  label,
  onClick,
  disabled,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
    >
      {children}
    </button>
  );
}
