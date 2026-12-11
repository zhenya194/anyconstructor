import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import { broadcastTarget, mediaRefPath } from "@/lib/codegen/shared";
import type { Block, CommandBlock, Flow } from "@/lib/flow";

const cmd = (name: string, blocks: Block[]): CommandBlock => ({
  id: `id-${name}`,
  trigger: "command",
  name,
  description: "",
  blocks,
});

const flow = (commands: CommandBlock[]): Flow => ({
  commands,
  init: [],
  layout: {},
  initPos: { c: 0, r: 0 },
});

const b = (value: Record<string, unknown>): Block => value as unknown as Block;

const discord = (blocks: Block[]) =>
  generateBotFiles("edge", flow([cmd("start", blocks)]), "single", "discord")["bot.py"]!;

const telegram = (blocks: Block[]) =>
  generateBotFiles("edge", flow([cmd("start", blocks)]), "single", "telegram")["bot.py"]!;

describe("Discord codegen edge branches", () => {
  it("sends a plain message for an empty button list", () => {
    const py = discord([b({ id: "x", type: "buttons", text: "hi", buttons: [] })]);
    expect(py).toContain('await message.channel.send("hi")');
    expect(py).not.toContain("make_buttons_view");
  });

  it("renders button tuples for url and callback buttons", () => {
    const py = discord([
      b({
        id: "x",
        type: "buttons",
        text: "choose",
        buttons: [
          { label: "Docs", kind: "url", value: "https://example.com" },
          { label: "Ping", kind: "callback", value: "ping" },
        ],
      }),
    ]);
    expect(py).toContain("make_buttons_view");
    expect(py).toContain("# нужен ручной обработчик");
  });

  it("skips select menus without options and defaults the placeholder", () => {
    const empty = discord([
      b({ id: "x", type: "select_menu", text: "pick", placeholder: "", variable: "", options: [] }),
    ]);
    expect(empty).toContain("pass  # добавьте варианты списка");

    const filled = discord([
      b({
        id: "x",
        type: "select_menu",
        text: "pick",
        placeholder: "Choose",
        variable: "choice",
        options: ["a", "b"],
      }),
    ]);
    expect(filled).toContain("make_select_view");
    expect(filled).toContain('"Choose"');

    const noPlaceholder = discord([
      b({
        id: "x",
        type: "select_menu",
        text: "pick",
        placeholder: "",
        variable: "",
        options: ["a"],
      }),
    ]);
    expect(noPlaceholder).toContain('make_select_view(["a"], "", "")');
  });

  it("renders every embed shape", () => {
    expect(
      discord([b({ id: "x", type: "embed", title: "T", description: "", color: "" })]),
    ).toContain('title="T"');
    expect(
      discord([b({ id: "x", type: "embed", title: "", description: "D", color: "" })]),
    ).toContain('description="D"');
    expect(
      discord([b({ id: "x", type: "embed", title: "T", description: "D", color: "#aabbcc" })]),
    ).toContain("color=0xaabbcc");
    expect(
      discord([b({ id: "x", type: "embed", title: "", description: "", color: "" })]),
    ).toContain('description="\\u200b"');
  });

  it("requires a numeric role id and renders both role actions", () => {
    expect(discord([b({ id: "x", type: "set_role", action: "give", roleId: "" })])).toContain(
      "pass  # укажите ID роли",
    );
    const give = discord([b({ id: "x", type: "set_role", action: "give", roleId: "123" })]);
    expect(give).toContain("add_roles");
    const remove = discord([b({ id: "x", type: "set_role", action: "remove", roleId: "123" })]);
    expect(remove).toContain("remove_roles");
  });

  it("falls back to a neutral emoji past the numbered poll reactions", () => {
    const options = Array.from({ length: 11 }, (_, i) => `option ${i}`);
    const py = discord([b({ id: "x", type: "poll", question: "Pick", options })]);
    expect(py).toContain("▪️");
    expect(py).toContain("_poll_lines");
  });

  it("handles reactions, asks, variables, pin and delete", () => {
    const py = discord([
      b({ id: "r", type: "reaction", emoji: "👍", big: false }),
      b({ id: "a", type: "ask", text: "name?", variable: "name" }),
      b({ id: "v", type: "set_variable", variable: "v", value: "1" }),
      b({ id: "p", type: "pin_message" }),
      b({ id: "du", type: "delete_message", target: "user" }),
      b({ id: "db", type: "delete_message", target: "bot_last" }),
    ]);
    expect(py).toContain("add_reaction");
    expect(py).toContain("wait_for_reply");
    expect(py).toContain('uvars["v"]');
    expect(py).toContain("sent_msg.pin()");
    expect(py).toContain("await message.delete()");
    expect(py).toContain("sent_msg.delete()");
  });

  it("renders http blocks with and without body/variable", () => {
    const full = discord([
      b({
        id: "h",
        type: "http_request",
        method: "POST",
        url: "https://x",
        body: "b",
        variable: "res",
      }),
    ]);
    expect(full).toContain('uvars["res"] = await http_request');
    expect(full).toContain('"POST"');

    const minimal = discord([
      b({ id: "h", type: "http_request", method: "GET", url: "https://x", body: "", variable: "" }),
    ]);
    expect(minimal).toContain("await http_request(");
    expect(minimal).not.toContain('uvars["res"]');
  });

  it("renders delays, gotos and admin guards", () => {
    const py = discord([
      b({ id: "d", type: "delay", seconds: 2 }),
      b({ id: "g", type: "goto", command: "help" }),
      b({ id: "ai", type: "admin_if", permission: "settings", blocks: [] }),
    ]);
    expect(py).toContain("asyncio.sleep(2)");
    expect(py).toContain('if is_admin(uid, "settings"):');
    expect(py).toContain("help");
  });

  it("marks unsupported blocks with a comment", () => {
    const py = discord([
      b({ id: "q", type: "quiz", question: "q", options: ["a", "b"], correct: 0, explanation: "" }),
      b({
        id: "rk",
        type: "reply_keyboard",
        text: "",
        rows: [["a"]],
        resize: true,
        oneTime: false,
        placeholder: "",
      }),
      b({ id: "rmk", type: "remove_keyboard", text: "" }),
      b({ id: "fs", type: "fsm_set", step: "s" }),
      b({ id: "fr", type: "fsm_reset" }),
      b({ id: "fi", type: "fsm_if", step: "s", blocks: [] }),
      b({ id: "fl", type: "fsm_listen", step: "s", variable: "", blocks: [] }),
    ]);
    expect(py.match(/блок не поддерживается в Discord/g)!.length).toBe(7);
  });

  it("renders every database block form and its invalid guards", () => {
    const valid = discord([
      b({
        id: "di",
        type: "db_insert",
        table: "t",
        values: [
          { column: "a", value: "1" },
          { column: "", value: "x" },
        ],
      }),
      b({
        id: "dg",
        type: "db_get",
        table: "t",
        column: "",
        conditions: [
          { column: "a", value: "1" },
          { column: "", value: "x" },
        ],
        variable: "v",
      }),
      b({
        id: "du",
        type: "db_update",
        table: "t",
        values: [
          { column: "a", value: "2" },
          { column: "", value: "x" },
        ],
        conditions: [{ column: "id", value: "1" }],
      }),
      b({ id: "dd", type: "db_delete", table: "t", conditions: [{ column: "id", value: "1" }] }),
    ]);
    expect(valid).toContain("INSERT INTO");
    expect(valid).toContain("SELECT * FROM");
    expect(valid).toContain("UPDATE");
    expect(valid).toContain("DELETE FROM");

    const invalid = discord([
      b({ id: "di", type: "db_insert", table: "", values: [] }),
      b({ id: "dg", type: "db_get", table: "", column: "", conditions: [], variable: "" }),
      b({ id: "du", type: "db_update", table: "", values: [], conditions: [] }),
      b({ id: "dd", type: "db_delete", table: "", conditions: [] }),
    ]);
    expect(invalid.match(/pass {2}#/g)!.length).toBe(4);
  });

  it("escapes empty message text as a zero-width space", () => {
    expect(discord([b({ id: "m", type: "message", text: "" })])).toContain("\\u200b");
  });
});

describe("Telegram codegen edge branches", () => {
  it("sends a plain message for an empty button list", () => {
    const py = telegram([b({ id: "x", type: "buttons", text: "hi", buttons: [] })]);
    expect(py).toContain("await message.answer");
    expect(py).not.toContain("InlineKeyboardMarkup");
  });

  it("renders keyboards with and without placeholder and toggles flags", () => {
    const py = telegram([
      b({
        id: "x",
        type: "reply_keyboard",
        text: "kb",
        rows: [["a", "b"], ["c"]],
        resize: false,
        oneTime: true,
        placeholder: "type here",
      }),
      b({
        id: "y",
        type: "reply_keyboard",
        text: "",
        rows: [],
        resize: true,
        oneTime: false,
        placeholder: "",
      }),
    ]);
    expect(py).toContain("resize_keyboard=False");
    expect(py).toContain("one_time_keyboard=True");
    expect(py).toContain('input_field_placeholder="type here"');
    expect(py).toContain("resize_keyboard=True");
  });

  it("renders quiz with and without an explanation, reaction sizes and polls", () => {
    const py = telegram([
      b({ id: "q", type: "quiz", question: "q", options: ["a", "b"], correct: 1, explanation: "" }),
      b({
        id: "q2",
        type: "quiz",
        question: "q2",
        options: ["a", "b"],
        correct: 0,
        explanation: "why",
      }),
      b({ id: "p", type: "poll", question: "poll", options: ["a", "b"] }),
      b({ id: "r", type: "reaction", emoji: "👍", big: true }),
      b({ id: "r2", type: "reaction", emoji: "👍", big: false }),
    ]);
    expect(py).toContain("answer_poll");
    expect(py.match(/explanation=/g)).toHaveLength(1);
    expect(py).toContain("is_big=True");
    expect(py).toContain("is_big=False");
  });

  it("renders pin/delete and http variants", () => {
    const py = telegram([
      b({ id: "p", type: "pin_message" }),
      b({ id: "du", type: "delete_message", target: "user" }),
      b({ id: "db", type: "delete_message", target: "bot_last" }),
      b({
        id: "h",
        type: "http_request",
        method: "POST",
        url: "https://x",
        body: "",
        variable: "",
      }),
      b({
        id: "h2",
        type: "http_request",
        method: "GET",
        url: "https://x",
        body: "b",
        variable: "v",
      }),
    ]);
    expect(py).toContain("sent_msg.pin()");
    expect(py).toContain("await message.delete()");
    expect(py).toContain("sent_msg.delete()");
    expect(py).toContain('uvars["v"] = await http_request');
  });

  it("handles fsm blocks with and without a step", () => {
    const py = telegram([
      b({ id: "s", type: "fsm_set", step: " " }),
      b({ id: "s2", type: "fsm_set", step: "wait" }),
      b({ id: "r", type: "fsm_reset" }),
      b({ id: "i", type: "fsm_if", step: "", blocks: [] }),
      b({ id: "i2", type: "fsm_if", step: "wait", blocks: [] }),
      b({ id: "l", type: "fsm_listen", step: "", variable: "", blocks: [] }),
      b({ id: "l2", type: "fsm_listen", step: "wait", variable: "x", blocks: [] }),
    ]);
    expect(py).toContain("pass  # укажите шаг диалога");
    expect(py).toContain('set_user_step(uid, "wait")');
    expect(py).toContain("clear_user_step(uid)");
    expect(py).toContain("# не указан шаг");
    expect(py).toContain("# шаг «wait»");
  });

  it("marks Discord-only blocks and renders DB guards", () => {
    const py = telegram([
      b({ id: "e", type: "embed", title: "t", description: "", color: "" }),
      b({ id: "sr", type: "set_role", action: "give", roleId: "1" }),
      b({ id: "sm", type: "select_menu", text: "", placeholder: "", options: ["a"], variable: "" }),
      b({ id: "di", type: "db_insert", table: "", values: [] }),
      b({ id: "dg", type: "db_get", table: "", column: "", conditions: [], variable: "" }),
      b({ id: "du", type: "db_update", table: "", values: [], conditions: [] }),
      b({ id: "dd", type: "db_delete", table: "", conditions: [] }),
    ]);
    expect(py.match(/блок доступен только в Discord/g)!.length).toBe(3);
    expect(py.match(/pass {2}#/g)!.length).toBeGreaterThanOrEqual(4);
  });
});

describe("broadcast and media edge branches", () => {
  const media = (source: "url" | "file_id" | "file", kind = "photo") => ({
    kind,
    source,
    url: source === "url" ? "https://example.com/a.png" : "",
    fileId: source === "file_id" ? "tg-file" : "",
    file: source === "file" ? "asset-1" : "",
    name: "a.png",
  });

  it("treats a broadcast without a table as a normal message", () => {
    expect(
      broadcastTarget(
        b({ id: "m", type: "message", text: "hi", recipients: "all", broadcastTable: "  " }),
      ),
    ).toBeNull();
    expect(mediaRefPath("asset-9")).toBe("media/asset-9");
  });

  it("sends a Discord broadcast with an uploaded file or a link fallback", () => {
    const withFile = discord([
      b({
        id: "m",
        type: "message",
        text: "hi",
        recipients: "all",
        broadcastTable: "users",
        media: media("file"),
      }),
    ]);
    expect(withFile).toContain('await _user.send("hi", file=discord.File(');

    const withLink = discord([
      b({
        id: "m",
        type: "message",
        text: "hi",
        recipients: "all",
        broadcastTable: "users",
        media: media("url"),
      }),
    ]);
    expect(withLink).toContain('await _user.send("hi" + "\\n" + "https://example.com/a.png")');
  });

  it("explains a Discord scheduled job without recipients", () => {
    const py = discord([
      b({
        id: "m",
        type: "message",
        text: "hi",
        schedule: { kind: "daily", time: "09:00" },
      }),
    ]);
    expect(py).toContain("pass  #");
  });

  it("sends Telegram broadcasts with media captions", () => {
    const py = telegram([
      b({
        id: "m",
        type: "message",
        text: "hi",
        recipients: "all",
        broadcastTable: "users",
        media: media("file_id", "sticker"),
      }),
    ]);
    expect(py).toContain("send_sticker(");
    expect(py).toContain("_tgt[0]");
  });
});
