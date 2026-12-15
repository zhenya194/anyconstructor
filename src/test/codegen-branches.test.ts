import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import {
  adminDict,
  commandIdents,
  envValue,
  initDbDef,
  secretEnvLines,
} from "@/lib/codegen/shared";
import type { Block, CommandBlock, Flow, InitBlock, TriggerKind } from "@/lib/flow";

const b = (value: Record<string, unknown>): Block => value as unknown as Block;

const cmd = (
  name: string,
  blocks: Block[],
  trigger: TriggerKind = "command",
  description = "",
): CommandBlock => ({ id: `id-${name}-${trigger}`, trigger, name, description, blocks });

const flow = (commands: CommandBlock[], init: InitBlock[] = []): Flow => ({
  commands,
  init,
  layout: {},
  initPos: { c: 0, r: 0 },
});

describe("codegen shared helpers", () => {
  it("quotes env values only when they need it", () => {
    expect(envValue("")).toBe("");
    expect(envValue("sk_abc-123/x=1")).toBe("sk_abc-123/x=1");
    expect(envValue("with space")).toBe('"with space"');
    expect(envValue('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
  });

  it("builds empty and populated secret env blocks", () => {
    expect(secretEnvLines([])).toEqual([]);
    expect(secretEnvLines(["TOKEN"])).toContain("TOKEN=");
    expect(secretEnvLines(["TOKEN"], { TOKEN: "a b" })).toContain('TOKEN="a b"');
  });

  it("disambiguates duplicate command identifiers", () => {
    const idents = commandIdents(
      flow([cmd("start", []), cmd("start", []), cmd("", [], "message"), cmd("hi", [], "message")]),
    );
    expect(idents[0]).toBe("start");
    expect(idents[1]).toBe("start_1");
    expect(idents).toHaveLength(4);
    expect(new Set(idents).size).toBe(4);
  });

  it("skips empty admin ids and keeps numeric ones", () => {
    const dict = adminDict(
      flow(
        [],
        [
          b({
            id: "a",
            type: "admin",
            admins: [
              { userId: "  ", permissions: ["settings"] },
              { userId: "42", permissions: ["secrets", "settings"] },
              { userId: "abc", permissions: ["settings"] },
            ],
          }) as unknown as InitBlock,
        ],
      ),
    );
    expect(dict).toContain("42: {");
    expect(dict).toContain("0: {");
    expect(dict).not.toContain('"":');
  });

  it("skips nameless tables and tables without usable columns", () => {
    const sql = initDbDef(
      flow(
        [],
        [
          b({
            id: "d",
            type: "db_init",
            tables: [
              { name: "", columns: [{ name: "a", type: "text" }] },
              { name: "empty", columns: [{ name: "", type: "text" }] },
              {
                name: "dupes",
                columns: [
                  { name: "Name", type: "text" },
                  { name: "name", type: "text" },
                  { name: "id", type: "integer" },
                ],
              },
            ],
          }) as unknown as InitBlock,
        ],
      ),
    ).join("\n");
    expect(sql).toContain("dupes");
    expect(sql).toContain('\\"id\\" INTEGER');
    expect(sql).not.toContain("AUTOINCREMENT");
    expect(sql).not.toContain("empty");
  });
});

describe("telegram codegen: remaining branches", () => {
  it("renders the reply-keyboard removal block with its imports", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [b({ id: "r", type: "remove_keyboard", text: "bye" })])]),
      "single",
      "telegram",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("ReplyKeyboardRemove");
    expect(py).toContain("reply_markup=ReplyKeyboardRemove()");
  });

  it("clears the menu when every picked command is gone", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [b({ id: "m", type: "message", text: "hi" })])],
        [
          b({
            id: "menu",
            type: "commands_menu",
            all: false,
            commands: ["missing"],
          }) as unknown as InitBlock,
        ],
      ),
      "single",
      "telegram",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("Меню ссылается на удалённые команды");
    expect(py).toContain("await bot.set_my_commands([])");
  });

  it("wires payments, callbacks and step listeners in multi-file mode", () => {
    const stepsInsideAdmin = b({
      id: "listen",
      type: "fsm_listen",
      step: "waiting",
      variable: "answer",
      blocks: [
        b({ id: "d", type: "delay", seconds: 1 }),
        b({ id: "ask2", type: "ask", text: "more", variable: "more" }),
        b({ id: "db2", type: "db_insert", table: "t", values: [{ column: "a", value: "1" }] }),
        b({ id: "t2", type: "message", text: "got {answer}" }),
      ],
    });
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("paid", [b({ id: "m1", type: "message", text: "thanks" })], "message"),
        cmd("press", [b({ id: "m2", type: "message", text: "pressed" })], "callback"),
        cmd("hello", [b({ id: "m3", type: "message", text: "hi" })], "message"),
        cmd("start", [
          b({ id: "d1", type: "delay", seconds: 1 }),
          b({ id: "admin", type: "admin_if", permission: "settings", blocks: [stepsInsideAdmin] }),
          b({
            id: "h",
            type: "http_request",
            method: "GET",
            url: "https://example.com/{answer}",
            body: "",
            variable: "r",
          }),
        ]),
      ]),
      "multi",
      "telegram",
    );

    expect(files["handlers/h_paid.py"]).toContain('@router.message(F.text == "paid")');
    expect(files["handlers/h_press.py"]).toContain("@router.callback_query(");
    expect(files["handlers/__init__.py"]).toContain("include_router");
    expect(files["handlers/steps.py"]).toContain("from config import is_admin");
    expect(files["handlers/steps.py"]).toContain("import asyncio");
    expect(files["handlers/steps.py"]).toContain(
      "from db import db_exec, db_fetch_all, db_fetch_one",
    );
    expect(files["handlers/steps.py"]).toContain("wait_for_reply");
    expect(files["handlers/steps.py"]).toContain("fmt");
    expect(files["handlers/h_start.py"]).toContain("from config import is_admin");
    expect(files["handlers/h_start.py"]).toContain("import asyncio");
  });
});

describe("telegram codegen: multi-file webhook and secret steps", () => {
  it("emits the aiohttp webhook server in multi-file mode", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [b({ id: "m", type: "message", text: "hi" })])],
        [b({ id: "menu", type: "commands_menu", all: true, commands: [] }) as unknown as InitBlock],
      ),
      "multi",
      "telegram",
      {
        webhook: {
          port: 41234,
          secret: "abc123",
          path: "/webhook/abc123",
          url: "https://example.com/webhook/abc123",
        },
      },
    );
    const main = files["main.py"]!;
    expect(main).toContain("from aiohttp import web");
    expect(main).toContain("dp.feed_webhook_update(bot, update)");
    expect(main).toContain("await bot.set_webhook(WEBHOOK_URL");
    expect(main).toContain("await bot.set_my_commands(");
  });

  it("imports the secret-aware http helper in the steps module", () => {
    const step = b({
      id: "listen",
      type: "fsm_listen",
      step: "waiting",
      variable: "",
      blocks: [
        b({
          id: "h",
          type: "http_request",
          method: "GET",
          url: "https://example.com/?k={secret:TOKEN}",
          body: "",
          variable: "",
        }),
      ],
    });
    const files = generateBotFiles("demo", flow([cmd("start", [step])]), "multi", "telegram");
    expect(files["handlers/steps.py"]).toContain("from api import fmt_secrets, http_request");
  });
});

describe("discord codegen: remaining branches", () => {
  it("wires delays, admin guards and storage in multi-file mode", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          b({ id: "d", type: "delay", seconds: 1 }),
          b({
            id: "admin",
            type: "admin_if",
            permission: "settings",
            blocks: [
              b({ id: "ask", type: "ask", text: "name?", variable: "name" }),
              b({ id: "db", type: "db_insert", table: "t", values: [{ column: "a", value: "1" }] }),
              b({ id: "t", type: "message", text: "hi {name}" }),
              b({
                id: "btns",
                type: "buttons",
                text: "pick",
                buttons: [{ label: "A", kind: "callback", value: "a" }],
              }),
            ],
          }),
          b({
            id: "http",
            type: "http_request",
            method: "GET",
            url: "https://example.com",
            body: "",
            variable: "",
          }),
        ]),
      ]),
      "multi",
      "discord",
    );

    const handlers = files["handlers/h_start.py"]!;
    expect(handlers).toContain("import asyncio");
    expect(handlers).toContain("from config import is_admin");
    expect(handlers).toContain("from db import db_exec, db_fetch_all, db_fetch_one");
    expect(handlers).toContain("wait_for_reply");
    expect(handlers).toContain("make_buttons_view");
    expect(files["api.py"]).toBeDefined();
    expect(files["db.py"]).toBeDefined();
    expect(files["storage.py"]).toContain("make_buttons_view");
  });

  it("keeps messages with a populated description and command ids unique", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [b({ id: "t", type: "message", text: "hi" })], "command", "Starts")]),
      "multi",
      "discord",
    );
    expect(Object.values(files).some((content) => content.includes("Команда /start"))).toBe(true);
  });
});

describe("codegen shared helper fallbacks", () => {
  it("covers unknown schedules, missing secret values, guards and goto without uid", async () => {
    const { adminGuard, gotoLines, scheduleLabel } = await import("@/lib/codegen/shared");
    expect(scheduleLabel({ kind: "weekly", weekday: 99, time: "10:00" } as never)).toContain(
      "понедельник",
    );
    expect(secretEnvLines(["TOKEN"], {})).toContain("TOKEN=");
    const weird = cmd("x", [], "weird" as TriggerKind);
    expect(commandIdents(flow([weird]))).toHaveLength(1);
    expect(adminGuard(undefined)).toContain('"settings"');
    expect(adminGuard("stats")).toContain('"stats"');
    const ctx = { idents: ["start"], modules: [], names: ["start"], mediaPaths: undefined };
    expect(gotoLines("start", 1, ctx).join("\n")).toContain("await run_start(message)");
    expect(gotoLines("start", 1, ctx, "uid").join("\n")).toContain("run_start(message, uid)");
  });
});
