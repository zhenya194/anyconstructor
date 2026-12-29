import type { ReactNode } from "react";
import {
  ShieldCheck,
  Menu,
  Database,
  UserCheck,
  Tag,
  MessageSquare,
  LayoutGrid,
  PanelTop,
  Keyboard,
  KeyboardOff,
  Vote,
  Trophy,
  SmilePlus,
  Pin,
  MessageSquareX,
  MessageCircleQuestion,
  Variable,
  Webhook,
  ListPlus,
  Search,
  SquarePen,
  PencilLine,
  Eraser,
  CornerDownRight,
  Clock,
  Flag,
  Hourglass,
  GitBranch,
  RotateCcw,
  Slash,
  MessageCircle,
  MousePointerClick,
  ListChecks,
} from "lucide-react";
import {
  isInitBlock,
  type Block,
  type BlockType,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type TriggerKind,
} from "@/lib/flow";
import type { Translation } from "@/lib/i18n";
export type BlockGroup = "message" | "keyboard" | "db" | "dialog" | "more";

export function getInitMeta(
  t: Translation,
): { type: InitBlockType; label: string; icon: ReactNode }[] {
  return [
    { type: "admin", label: t.editor.initMeta.admin, icon: <ShieldCheck className="h-4 w-4" /> },
    {
      type: "commands_menu",
      label: t.editor.initMeta.commands_menu,
      icon: <Menu className="h-4 w-4" />,
    },
    { type: "db_init", label: t.editor.initMeta.db_init, icon: <Database className="h-4 w-4" /> },
  ];
}

export function getBlockMeta(
  t: Translation,
): { type: BlockType; label: string; icon: ReactNode; group: BlockGroup }[] {
  return [
    {
      type: "admin_if",
      label: t.editor.blockMeta.admin_if,
      icon: <UserCheck className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "set_role",
      label: t.editor.blockMeta.set_role,
      icon: <Tag className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "message",
      label: t.editor.blockMeta.message,
      icon: <MessageSquare className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "buttons",
      label: t.editor.blockMeta.buttons,
      icon: <LayoutGrid className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "select_menu",
      label: t.editor.blockMeta.select_menu,
      icon: <ListChecks className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "embed",
      label: t.editor.blockMeta.embed,
      icon: <PanelTop className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "reply_keyboard",
      label: t.editor.blockMeta.reply_keyboard,
      icon: <Keyboard className="h-4 w-4" />,
      group: "keyboard",
    },
    {
      type: "remove_keyboard",
      label: t.editor.blockMeta.remove_keyboard,
      icon: <KeyboardOff className="h-4 w-4" />,
      group: "keyboard",
    },
    {
      type: "poll",
      label: t.editor.blockMeta.poll,
      icon: <Vote className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "quiz",
      label: t.editor.blockMeta.quiz,
      icon: <Trophy className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "reaction",
      label: t.editor.blockMeta.reaction,
      icon: <SmilePlus className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "pin_message",
      label: t.editor.blockMeta.pin_message,
      icon: <Pin className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "delete_message",
      label: t.editor.blockMeta.delete_message,
      icon: <MessageSquareX className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "edit_message",
      label: t.editor.blockMeta.edit_message,
      icon: <PencilLine className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "ask",
      label: t.editor.blockMeta.ask,
      icon: <MessageCircleQuestion className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "set_variable",
      label: t.editor.blockMeta.set_variable,
      icon: <Variable className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "http_request",
      label: t.editor.blockMeta.http_request,
      icon: <Webhook className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "goto",
      label: t.editor.blockMeta.goto,
      icon: <CornerDownRight className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "delay",
      label: t.editor.blockMeta.delay,
      icon: <Clock className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "fsm_set",
      label: t.editor.blockMeta.fsm_set,
      icon: <Flag className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_listen",
      label: t.editor.blockMeta.fsm_listen,
      icon: <Hourglass className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_if",
      label: t.editor.blockMeta.fsm_if,
      icon: <GitBranch className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_reset",
      label: t.editor.blockMeta.fsm_reset,
      icon: <RotateCcw className="h-4 w-4" />,
      group: "dialog",
    },
    // DB blocks go last: yellow blocks sit after the light-green dialog and «more» ones.
    {
      type: "db_insert",
      label: t.editor.blockMeta.db_insert,
      icon: <ListPlus className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_get",
      label: t.editor.blockMeta.db_get,
      icon: <Search className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_update",
      label: t.editor.blockMeta.db_update,
      icon: <SquarePen className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_delete",
      label: t.editor.blockMeta.db_delete,
      icon: <Eraser className="h-4 w-4" />,
      group: "db",
    },
  ];
}

/** Order of the block groups in the «add block» menus: yellow DB group always comes last. */
export const BLOCK_GROUP_ORDER: readonly BlockGroup[] = [
  "message",
  "keyboard",
  "more",
  "dialog",
  "db",
];

export function getBlockGroupLabels(t: Translation): Record<BlockGroup, string> {
  const all: Record<BlockGroup, string> = {
    message: t.editor.blockGroups.message,
    keyboard: t.editor.blockGroups.keyboard,
    db: t.editor.blockGroups.db,
    dialog: t.editor.blockGroups.dialog,
    more: t.editor.blockGroups.more,
  };
  // Build in BLOCK_GROUP_ORDER so `Object.keys` callers get the menu order too.
  return Object.fromEntries(BLOCK_GROUP_ORDER.map((g) => [g, all[g]])) as Record<
    BlockGroup,
    string
  >;
}

export function getTriggerMeta(
  t: Translation,
): { trigger: TriggerKind; label: string; icon: ReactNode; hint: string }[] {
  return [
    {
      trigger: "command",
      label: t.editor.triggers.command,
      icon: <Slash className="h-4 w-4" />,
      hint: "start",
    },
    {
      trigger: "message",
      label: t.editor.triggers.message,
      icon: <MessageCircle className="h-4 w-4" />,
      hint: t.editor.triggers.message,
    },
    {
      trigger: "callback",
      label: t.editor.triggers.callback,
      icon: <MousePointerClick className="h-4 w-4" />,
      hint: t.editor.triggers.callbackHint,
    },
  ];
}

/** Tile accent: init blocks orange, DB command blocks yellow, dialog (FSM) blocks dark green. */
export function blockTone(b: Block | InitBlock): "orange" | "yellow" | "green" | undefined {
  if (isInitBlock(b)) return "orange";
  if (b.type.startsWith("db_")) return "yellow";
  if (b.type.startsWith("fsm_")) return "green";
  return undefined;
}

/** Blocks save/download when a command is unnamed or names repeat. */
export function flowProblem(flow: Flow, t: Translation): string | null {
  const names = flow.commands.map((c) => c.name.trim());
  if (names.some((n) => !n)) return t.editor.flowErrors.commandNeedsName;
  if (new Set(names).size !== names.length) return t.editor.flowErrors.duplicateNames;
  return null;
}
