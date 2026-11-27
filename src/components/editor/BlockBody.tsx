import { useEditor } from "./EditorContext";
import { isInitBlock, type Block, type InitBlock } from "@/lib/flow";
import type { BlockEditorUpd } from "./blocks/common";
import { AdminEditor, AdminIfEditor } from "./blocks/admin";
import { FsmSetEditor, FsmResetEditor, FsmIfEditor, FsmListenEditor } from "./blocks/fsm";
import { CommandsMenuEditor, DbInitEditor } from "./blocks/init";
import {
  MessageEditor,
  ButtonsEditor,
  ReplyKeyboardEditor,
  RemoveKeyboardEditor,
} from "./blocks/message";
import { PollEditor, QuizEditor } from "./blocks/poll";
import {
  ReactionEditor,
  AskEditor,
  SetVariableEditor,
  PinMessageEditor,
  DeleteMessageEditor,
  HttpRequestEditor,
  GotoEditor,
  DelayEditor,
} from "./blocks/actions";
import { DbInsertEditor, DbGetEditor, DbUpdateEditor, DbDeleteEditor } from "./blocks/db";
import { StarsInvoiceEditor, StarsRefundEditor } from "./blocks/stars";
import { EmbedEditor, SetRoleEditor, SelectMenuEditor } from "./blocks/discord";

/** Renders the settings panel of one block (or init block). */
export function BlockBody({ cid, b }: { cid: string | null; b: Block | InitBlock }) {
  const { updateBlock, updateInit } = useEditor();
  const upd: BlockEditorUpd = (fn) => {
    if (cid) updateBlock(cid, b.id, fn);
    else if (isInitBlock(b)) updateInit(b.id, fn);
    else updateBlock(null, b.id, fn);
  };

  switch (b.type) {
    case "admin":
      return <AdminEditor b={b} upd={upd} cid={cid} />;
    case "admin_if":
      return <AdminIfEditor b={b} upd={upd} cid={cid} />;
    case "fsm_set":
      return <FsmSetEditor b={b} upd={upd} cid={cid} />;
    case "fsm_reset":
      return <FsmResetEditor b={b} upd={upd} cid={cid} />;
    case "fsm_if":
      return <FsmIfEditor b={b} upd={upd} cid={cid} />;
    case "fsm_listen":
      return <FsmListenEditor b={b} upd={upd} cid={cid} />;
    case "commands_menu":
      return <CommandsMenuEditor b={b} upd={upd} cid={cid} />;
    case "message":
      return <MessageEditor b={b} upd={upd} cid={cid} />;
    case "buttons":
      return <ButtonsEditor b={b} upd={upd} cid={cid} />;
    case "reply_keyboard":
      return <ReplyKeyboardEditor b={b} upd={upd} cid={cid} />;
    case "remove_keyboard":
      return <RemoveKeyboardEditor b={b} upd={upd} cid={cid} />;
    case "poll":
      return <PollEditor b={b} upd={upd} cid={cid} />;
    case "quiz":
      return <QuizEditor b={b} upd={upd} cid={cid} />;
    case "reaction":
      return <ReactionEditor b={b} upd={upd} cid={cid} />;
    case "ask":
      return <AskEditor b={b} upd={upd} cid={cid} />;
    case "set_variable":
      return <SetVariableEditor b={b} upd={upd} cid={cid} />;
    case "pin_message":
      return <PinMessageEditor b={b} upd={upd} cid={cid} />;
    case "delete_message":
      return <DeleteMessageEditor b={b} upd={upd} cid={cid} />;
    case "http_request":
      return <HttpRequestEditor b={b} upd={upd} cid={cid} />;
    case "goto":
      return <GotoEditor b={b} upd={upd} cid={cid} />;
    case "delay":
      return <DelayEditor b={b} upd={upd} cid={cid} />;
    case "db_init":
      return <DbInitEditor b={b} upd={upd} cid={cid} />;
    case "db_insert":
      return <DbInsertEditor b={b} upd={upd} cid={cid} />;
    case "db_get":
      return <DbGetEditor b={b} upd={upd} cid={cid} />;
    case "db_update":
      return <DbUpdateEditor b={b} upd={upd} cid={cid} />;
    case "db_delete":
      return <DbDeleteEditor b={b} upd={upd} cid={cid} />;
    case "stars_invoice":
      return <StarsInvoiceEditor b={b} upd={upd} cid={cid} />;
    case "stars_refund":
      return <StarsRefundEditor b={b} upd={upd} cid={cid} />;
    case "embed":
      return <EmbedEditor b={b} upd={upd} cid={cid} />;
    case "set_role":
      return <SetRoleEditor b={b} upd={upd} cid={cid} />;
    case "select_menu":
      return <SelectMenuEditor b={b} upd={upd} cid={cid} />;
  }
}
