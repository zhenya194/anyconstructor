import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  Contact,
  FileText,
  Film,
  GripVertical,
  Image,
  Keyboard,
  KeyboardOff,
  LayoutGrid,
  Link2,
  Loader2,
  MapPin,
  MessageSquare,
  Mic,
  Music,
  Plus,
  Slash,
  Sticker,
  Trash2,
  Video,
  Vote,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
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
  clampDelay,
  clampPollOptionCount,
  MAX_KB_ROW_BUTTONS,
  MAX_KB_ROWS,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  newBlock,
  normalizeCommand,
  parseFlow,
  swap,
  uid,
  type Block,
  type BlockType,
  type ChatActionKind,
  type CommandBlock,
  type Flow,
  type InlineButtonKind,
  type MediaKind,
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

const MEDIA_KINDS: { kind: MediaKind; label: string; icon: ReactNode; caption: boolean }[] = [
  { kind: "photo", label: "Картинка", icon: <Image className="h-4 w-4" />, caption: true },
  { kind: "video", label: "Видео", icon: <Video className="h-4 w-4" />, caption: true },
  { kind: "document", label: "Файл", icon: <FileText className="h-4 w-4" />, caption: true },
  { kind: "audio", label: "Аудио", icon: <Music className="h-4 w-4" />, caption: true },
  { kind: "voice", label: "Голосовое", icon: <Mic className="h-4 w-4" />, caption: true },
  { kind: "animation", label: "GIF", icon: <Film className="h-4 w-4" />, caption: true },
  { kind: "sticker", label: "Стикер", icon: <Sticker className="h-4 w-4" />, caption: false },
];

const CHAT_ACTION_KINDS: { kind: ChatActionKind; label: string }[] = [
  { kind: "typing", label: "печатает…" },
  { kind: "upload_photo", label: "отправляет фото…" },
  { kind: "upload_video", label: "отправляет видео…" },
  { kind: "record_voice", label: "записывает голосовое…" },
  { kind: "upload_document", label: "отправляет файл…" },
  { kind: "choose_sticker", label: "выбирает стикер…" },
];

const BLOCK_META: { type: BlockType; label: string; icon: ReactNode }[] = [
  { type: "message", label: "Сообщение", icon: <MessageSquare className="h-4 w-4" /> },
  { type: "buttons", label: "Инлайн-кнопки", icon: <LayoutGrid className="h-4 w-4" /> },
  {
    type: "reply_keyboard",
    label: "Клавиатура (под вводом)",
    icon: <Keyboard className="h-4 w-4" />,
  },
  {
    type: "remove_keyboard",
    label: "Скрыть клавиатуру",
    icon: <KeyboardOff className="h-4 w-4" />,
  },
  { type: "location", label: "Геолокация", icon: <MapPin className="h-4 w-4" /> },
  { type: "contact", label: "Контакт", icon: <Contact className="h-4 w-4" /> },
  { type: "poll", label: "Опрос", icon: <Vote className="h-4 w-4" /> },
  { type: "chat_action", label: "Действие («печатает…»)", icon: <Loader2 className="h-4 w-4" /> },
  { type: "delay", label: "Пауза", icon: <Clock className="h-4 w-4" /> },
];

const kindMeta = (k: MediaKind) => MEDIA_KINDS.find((m) => m.kind === k)!;
function blockMeta(b: Block) {
  return b.type === "media" ? kindMeta(b.kind) : BLOCK_META.find((m) => m.type === b.type)!;
}
const mediaCaptionAllowed = (k: MediaKind) => kindMeta(k).caption;
const DND = "application/x-botforge";
const TG_MEDIA_HINT =
  "Telegram: один файл — одно сообщение. Картинку и файл нельзя отправить вместе, добавляйте их отдельными блоками.";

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
    update((f) => {
      const c = f.commands.find((x) => x.id === cid);
      if (c) fn(c);
    });
  const updateBlock = (cid: string, bid: string, fn: (b: Block) => void) =>
    updateCmd(cid, (c) => {
      const b = c.blocks.find((x) => x.id === bid);
      if (b) fn(b);
    });

  function addCommand() {
    const c: CommandBlock = {
      id: uid(),
      name: flow.commands.length === 0 ? "start" : "",
      description: "",
      blocks: [],
    };
    update((f) => {
      f.commands.push(c);
    });
    setSelId(c.id);
  }

  function addBlock(type: BlockType, opts?: { kind?: MediaKind; cid?: string | null }) {
    const target = opts?.cid ?? selId ?? flow.commands[flow.commands.length - 1]?.id;
    if (!target) {
      toast.error("Сначала добавьте команду");
      return;
    }
    updateCmd(target, (c) => {
      c.blocks.push(newBlock(type, opts?.kind));
    });
    setSelId(target);
  }

  // Drag payload: "new:<type>[:<kind>]" from the palette, "move:<cmdId>:<blockId>" for existing blocks.
  function onDropToCommand(e: DragEvent, cid: string, index?: number) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    const data = e.dataTransfer.getData(DND);
    const parts = data.split(":");
    if (parts[0] === "new") {
      const type = parts[1] as BlockType;
      if (type === ("command" as BlockType)) {
        addCommand();
        return;
      }
      const kind = parts[2] as MediaKind | undefined;
      updateCmd(cid, (c) => {
        c.blocks.splice(index ?? c.blocks.length, 0, newBlock(type, kind));
      });
    } else if (parts[0] === "move") {
      const fromCid = parts[1]!;
      const bid = parts[2]!;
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
    if (names.some((n) => !n)) {
      toast.error("У каждой команды должно быть название");
      return;
    }
    if (new Set(names).size !== names.length) {
      toast.error("Названия команд повторяются");
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("bots").update({ flow }).eq("id", id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setDirty(false);
    toast.success("Сохранено");
    qc.invalidateQueries({ queryKey: ["bot", id] });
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

  function renderBody(c: CommandBlock, b: Block) {
    switch (b.type) {
      case "message":
        return (
          <textarea
            value={b.text}
            rows={2}
            placeholder="Текст сообщения"
            className={`${field} resize-y`}
            onChange={(e) =>
              updateBlock(c.id, b.id, (x) => {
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
                updateBlock(c.id, b.id, (x) => {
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
                        updateBlock(c.id, b.id, (x) => {
                          if (x.type === "buttons") x.buttons[i]!.label = e.target.value;
                        })
                      }
                    />
                    <IconBtn
                      label="Убрать кнопку"
                      onClick={() =>
                        updateBlock(c.id, b.id, (x) => {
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
                        updateBlock(c.id, b.id, (x) => {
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
                        updateBlock(c.id, b.id, (x) => {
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
                    updateBlock(c.id, b.id, (x) => {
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
                updateBlock(c.id, b.id, (x) => {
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
                            updateBlock(c.id, b.id, (x) => {
                              if (x.type === "reply_keyboard") x.rows[ri]![bi] = e.target.value;
                            })
                          }
                        />
                        <IconBtn
                          label="Убрать кнопку"
                          onClick={() =>
                            updateBlock(c.id, b.id, (x) => {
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
                          updateBlock(c.id, b.id, (x) => {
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
                          updateBlock(c.id, b.id, (x) => {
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
                    updateBlock(c.id, b.id, (x) => {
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
                updateBlock(c.id, b.id, (x) => {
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
                    updateBlock(c.id, b.id, (x) => {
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
                    updateBlock(c.id, b.id, (x) => {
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
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "remove_keyboard") x.text = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Скрывает закреплённую клавиатуру (ReplyKeyboardRemove).
            </p>
          </div>
        );
      case "chat_action":
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={b.kind}
              onValueChange={(v) =>
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "chat_action") x.kind = v as ChatActionKind;
                })
              }
            >
              <SelectTrigger className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHAT_ACTION_KINDS.map((a) => (
                  <SelectItem key={a.kind} value={a.kind}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm">
              Показывать
              <input
                type="number"
                min={1}
                max={60}
                value={b.seconds}
                className="w-20 rounded-lg border bg-card px-2 py-1.5 outline-none focus:border-primary"
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "chat_action") x.seconds = clampDelay(Number(e.target.value));
                  })
                }
              />
              сек.
            </label>
          </div>
        );
      case "media":
        return (
          <div className="space-y-2">
            <Select
              value={b.kind}
              onValueChange={(v) =>
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "media") x.kind = v as MediaKind;
                })
              }
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MEDIA_KINDS.map((m) => (
                  <SelectItem key={m.kind} value={m.kind}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input
              value={b.url}
              placeholder="Ссылка на файл (https://…)"
              className={field}
              onChange={(e) =>
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "media") x.url = e.target.value;
                })
              }
            />
            {mediaCaptionAllowed(b.kind) ? (
              <input
                value={b.caption}
                placeholder="Подпись (до 1024 символов, необязательно)"
                maxLength={1024}
                className={field}
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "media") x.caption = e.target.value;
                  })
                }
              />
            ) : (
              <p className="text-xs text-muted-foreground">Стикер отправляется без подписи.</p>
            )}
          </div>
        );
      case "location":
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={b.latitude}
                placeholder="Широта, напр. 55.751244"
                className={field}
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "location") x.latitude = e.target.value;
                  })
                }
              />
              <input
                value={b.longitude}
                placeholder="Долгота, напр. 37.618423"
                className={field}
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "location") x.longitude = e.target.value;
                  })
                }
              />
            </div>
            <input
              value={b.label}
              placeholder="Название места (необязательно)"
              className={field}
              onChange={(e) =>
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "location") x.label = e.target.value;
                })
              }
            />
          </div>
        );
      case "contact":
        return (
          <div className="space-y-2">
            <input
              value={b.phone}
              placeholder="Телефон, напр. +79990001122"
              className={field}
              onChange={(e) =>
                updateBlock(c.id, b.id, (x) => {
                  if (x.type === "contact") x.phone = e.target.value;
                })
              }
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={b.firstName}
                placeholder="Имя"
                className={field}
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "contact") x.firstName = e.target.value;
                  })
                }
              />
              <input
                value={b.lastName}
                placeholder="Фамилия (необязательно)"
                className={field}
                onChange={(e) =>
                  updateBlock(c.id, b.id, (x) => {
                    if (x.type === "contact") x.lastName = e.target.value;
                  })
                }
              />
            </div>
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
                updateBlock(c.id, b.id, (x) => {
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
                      updateBlock(c.id, b.id, (x) => {
                        if (x.type === "poll") x.options[i] = e.target.value;
                      })
                    }
                  />
                  {b.options.length > MIN_POLL_OPTIONS && (
                    <IconBtn
                      label="Убрать вариант"
                      onClick={() =>
                        updateBlock(c.id, b.id, (x) => {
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
                    updateBlock(c.id, b.id, (x) => {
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
                updateBlock(c.id, b.id, (x) => {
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
    <div className="flex min-h-screen flex-col">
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

      <div className="grid flex-1 lg:grid-cols-[240px_1fr_340px]">
        <aside className="border-b p-5 lg:border-r lg:border-b-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Блоки
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Перетащите блок в команду или нажмите на него.
          </p>
          <div className="mt-3 space-y-2">
            <PaletteItem
              payload="new:command"
              icon={<Slash className="h-4 w-4" />}
              label="Команда"
              primary
              onClick={addCommand}
            />
            {BLOCK_META.map((b) => (
              <PaletteItem
                key={b.type}
                payload={`new:${b.type}`}
                icon={b.icon}
                label={b.label}
                onClick={() => addBlock(b.type)}
              />
            ))}
            {MEDIA_KINDS.map((m) => (
              <PaletteItem
                key={m.kind}
                payload={`new:media:${m.kind}`}
                icon={m.icon}
                label={m.label}
                onClick={() => addBlock("media", { kind: m.kind })}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{TG_MEDIA_HINT}</p>
        </aside>

        <main
          className="bg-glow overflow-auto p-6"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (e.dataTransfer.getData(DND) === "new:command") {
              e.preventDefault();
              addCommand();
            }
          }}
        >
          {flow.commands.length === 0 && (
            <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
              Перетащите сюда блок «Команда» или нажмите на него слева.
            </div>
          )}
          <div className="mx-auto flex max-w-xl flex-col gap-6">
            {flow.commands.map((c, ci) => (
              <div
                key={c.id}
                onClick={() => setSelId(c.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverId(c.id);
                }}
                onDragLeave={() => setOverId((o) => (o === c.id ? null : o))}
                onDrop={(e) => onDropToCommand(e, c.id)}
                className={`rounded-2xl border bg-card p-4 shadow-sm transition ${preview?.id === c.id ? "border-primary" : ""} ${overId === c.id ? "ring-2 ring-primary" : ""}`}
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <Slash className="h-4 w-4" />
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Команда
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
                      label="Удалить команду"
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
                    <span className="text-muted-foreground">/</span>
                    <input
                      value={c.name}
                      placeholder="start"
                      className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                      onChange={(e) =>
                        updateCmd(c.id, (x) => {
                          x.name = normalizeCommand(e.target.value);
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
                    <div
                      key={b.id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.setData(DND, `move:${c.id}:${b.id}`);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => onDropToCommand(e, c.id, bi)}
                      className="rounded-xl border bg-background p-3"
                    >
                      <div className="flex items-center gap-2">
                        <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" />
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-foreground">
                          {blockMeta(b).icon}
                        </span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {blockMeta(b).label}
                        </span>
                        <div className="ml-auto flex gap-1">
                          <IconBtn
                            label="Выше"
                            disabled={bi === 0}
                            onClick={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi - 1))}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn
                            label="Ниже"
                            disabled={bi === c.blocks.length - 1}
                            onClick={() => updateCmd(c.id, (x) => swap(x.blocks, bi, bi + 1))}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn
                            label="Удалить блок"
                            onClick={() =>
                              updateCmd(c.id, (x) => {
                                x.blocks = x.blocks.filter((y) => y.id !== b.id);
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconBtn>
                        </div>
                      </div>
                      <div className="mt-2">{renderBody(c, b)}</div>
                    </div>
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
                      <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
                        <DropdownMenuLabel>Сообщение</DropdownMenuLabel>
                        {BLOCK_META.filter((m) => m.type === "message" || m.type === "buttons").map(
                          (m) => (
                            <DropdownMenuItem
                              key={m.type}
                              onClick={() => addBlock(m.type, { cid: c.id })}
                            >
                              {m.icon}
                              {m.label}
                            </DropdownMenuItem>
                          ),
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>Клавиатуры</DropdownMenuLabel>
                        {BLOCK_META.filter(
                          (m) => m.type === "reply_keyboard" || m.type === "remove_keyboard",
                        ).map((m) => (
                          <DropdownMenuItem
                            key={m.type}
                            onClick={() => addBlock(m.type, { cid: c.id })}
                          >
                            {m.icon}
                            {m.label}
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>Медиа — отдельным сообщением</DropdownMenuLabel>
                        {MEDIA_KINDS.map((m) => (
                          <DropdownMenuItem
                            key={m.kind}
                            onClick={() => addBlock("media", { cid: c.id, kind: m.kind })}
                          >
                            {m.icon}
                            {m.label}
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>Ещё</DropdownMenuLabel>
                        {BLOCK_META.filter(
                          (m) =>
                            m.type === "location" ||
                            m.type === "contact" ||
                            m.type === "poll" ||
                            m.type === "chat_action" ||
                            m.type === "delay",
                        ).map((m) => (
                          <DropdownMenuItem
                            key={m.type}
                            onClick={() => addBlock(m.type, { cid: c.id })}
                          >
                            {m.icon}
                            {m.label}
                          </DropdownMenuItem>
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
                  <p className="text-xs text-muted-foreground">{TG_MEDIA_HINT}</p>
                </div>
              </div>
            ))}
            {flow.commands.length > 0 && (
              <button
                onClick={addCommand}
                className="flex items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground hover:border-primary hover:text-foreground"
              >
                <Plus className="h-4 w-4" /> Команда
              </button>
            )}
          </div>
        </main>

        <aside className="border-t p-5 lg:border-t-0 lg:border-l">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Предпросмотр
          </p>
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
                    /{preview.name || "…"}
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
  const bubble =
    "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  const empty = <span className="text-muted-foreground">Пустое сообщение</span>;
  switch (b.type) {
    case "message":
      return <p className={bubble}>{b.text || empty}</p>;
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
    case "media":
      return <MediaPreview kind={b.kind} url={b.url} caption={b.caption} bubble={bubble} />;
    case "location":
      return (
        <div className={`${bubble} flex items-center gap-2`}>
          <MapPin className="h-5 w-5 shrink-0 text-primary" />
          <div>
            <p>{b.label || "Точка на карте"}</p>
            {(b.latitude || b.longitude) && (
              <p className="text-xs text-muted-foreground">
                {b.latitude || "?"}, {b.longitude || "?"}
              </p>
            )}
          </div>
        </div>
      );
    case "contact":
      return (
        <div className={`${bubble} flex items-center gap-2`}>
          <Contact className="h-5 w-5 shrink-0 text-primary" />
          <div>
            <p>{[b.firstName, b.lastName].filter(Boolean).join(" ") || "Контакт"}</p>
            {b.phone && <p className="text-xs text-muted-foreground">{b.phone}</p>}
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
    case "chat_action":
      return (
        <p className="flex items-center justify-center gap-1.5 text-center text-xs italic text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          {CHAT_ACTION_KINDS.find((a) => a.kind === b.kind)?.label ?? "…"} {b.seconds} сек.
        </p>
      );
  }
}

function MediaPreview({
  kind,
  url,
  caption,
  bubble,
}: {
  kind: MediaKind;
  url: string;
  caption: string;
  bubble: string;
}) {
  const m = kindMeta(kind);
  const showCaption = mediaCaptionAllowed(kind) && caption;
  const fileName = url.split("/").pop()?.split("?")[0] || "файл";
  const visual = url ? (
    kind === "photo" || kind === "animation" || kind === "sticker" ? (
      <img src={url} alt={caption || m.label} className="max-h-48 rounded-xl object-cover" />
    ) : kind === "video" ? (
      <video src={url} className="max-h-48 rounded-xl" preload="metadata" />
    ) : (
      <div className="flex items-center gap-2 px-2 py-1.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-secondary text-primary">
          {m.icon}
        </span>
        <span className="max-w-40 truncate text-xs">{fileName}</span>
      </div>
    )
  ) : (
    <div className="flex h-24 w-40 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
      {m.icon}
    </div>
  );
  return (
    <div className={`${bubble} p-1`}>
      {visual}
      {showCaption && <p className="px-2 pt-1">{caption}</p>}
    </div>
  );
}

function PaletteItem({
  payload,
  icon,
  label,
  onClick,
  primary,
}: {
  payload: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      draggable
      onClick={onClick}
      onDragStart={(e) => e.dataTransfer.setData(DND, payload)}
      className="flex w-full cursor-grab items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm hover:border-primary active:cursor-grabbing"
    >
      <span
        className={`flex h-8 w-8 items-center justify-center rounded-lg ${primary ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground"}`}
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
