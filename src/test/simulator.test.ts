import { describe, expect, it } from "vitest";

import type { Block, CommandBlock, Flow, TriggerKind } from "@/lib/flow";
import { FlowSimulator, fmtVars } from "@/lib/simulator/engine";

let seq = 0;
const bid = () => `b${++seq}`;

function cmd(name: string, trigger: TriggerKind, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger, name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[], init: Flow["init"] = []): Flow {
  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

const botTexts = (s: ReturnType<FlowSimulator["getSnapshot"]>) =>
  s.feed.filter((f) => f.kind === "bot").map((f) => (f.kind === "bot" ? f.text : ""));

function freshEngine(flow: Flow, platform: "telegram" | "discord" = "telegram") {
  const engine = new FlowSimulator(platform, { delayScale: 0 });
  engine.restart(flow);
  return engine;
}

describe("fmtVars", () => {
  it("substitutes known variables and leaves unknown ones as-is", () => {
    expect(fmtVars("Привет {who}, {unknown}!", { who: "Женя" })).toBe("Привет Женя, {unknown}!");
  });

  it("ignores malformed placeholders", () => {
    expect(fmtVars("{} {1x} {ok_2}", { ok_2: "да" })).toBe("{} {1x} да");
  });
});

describe("FlowSimulator", () => {
  it("runs a command and substitutes variables", async () => {
    const flow = makeFlow([
      cmd("start", "command", [
        { id: bid(), type: "set_variable", variable: "who", value: "Мир" },
        { id: bid(), type: "message", text: "Привет, {who}!" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toContain("Привет, Мир!");
    expect(engine.getSnapshot().vars).toEqual({ who: "Мир" });
  });

  it("the ask block captures the next message into the variable", async () => {
    const flow = makeFlow([
      cmd("ask", "command", [
        { id: bid(), type: "ask", text: "Как тебя зовут?", variable: "name" },
        { id: bid(), type: "message", text: "Рад познакомиться, {name}!" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/ask");
    expect(botTexts(engine.getSnapshot())).toEqual(["Как тебя зовут?"]);
    await engine.sendText(flow, "Женя");
    expect(engine.getSnapshot().vars["name"]).toBe("Женя");
    expect(botTexts(engine.getSnapshot())).toEqual(["Как тебя зовут?", "Рад познакомиться, Женя!"]);
  });

  it("a message sent while waiting for an answer is not routed elsewhere", async () => {
    const flow = makeFlow([
      cmd("start", "command", [{ id: bid(), type: "message", text: "Команда start" }]),
      cmd("ask", "command", [{ id: bid(), type: "ask", text: "Ответ?", variable: "a" }]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/ask");
    await engine.sendText(flow, "/start"); // looks like a command, but is the pending answer
    expect(engine.getSnapshot().vars["a"]).toBe("/start");
    expect(botTexts(engine.getSnapshot())).not.toContain("Команда start");
  });

  it("fsm_listen catches any message while the user is on the step", async () => {
    const flow = makeFlow([
      cmd("dialog", "command", [
        { id: bid(), type: "fsm_set", step: "name" },
        {
          id: bid(),
          type: "fsm_listen",
          step: "name",
          variable: "name",
          blocks: [
            { id: bid(), type: "fsm_reset" },
            { id: bid(), type: "message", text: "Имя записано: {name}" },
          ],
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/dialog");
    expect(engine.getSnapshot().step).toBe("name");
    await engine.sendText(flow, "Кот");
    expect(engine.getSnapshot().step).toBe("");
    expect(botTexts(engine.getSnapshot())).toContain("Имя записано: Кот");
  });

  it("runs standalone blocks connected to any block of the handler", async () => {
    const flow: Flow = {
      ...makeFlow([
        cmd("start", "command", [
          { id: "b1", type: "message", text: "первый" },
          { id: "b2", type: "message", text: "второй" },
        ]),
      ]),
      standaloneBlocks: [{ id: "s1", type: "message", text: "из связи" }],
      connections: [{ id: "e1", fromId: "b1", toId: "s1", fromPort: "out", toPort: "in" }],
    };
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toEqual(["первый", "второй", "из связи"]);
  });

  it("finds a dialog listener in a block connected to the handler", async () => {
    const flow: Flow = {
      ...makeFlow([
        cmd("dialog", "command", [
          { id: "b1", type: "fsm_set", step: "name" },
          { id: "b2", type: "message", text: "Как тебя зовут?" },
        ]),
      ]),
      standaloneBlocks: [
        {
          id: "s1",
          type: "fsm_listen",
          step: "name",
          variable: "name",
          blocks: [{ id: "b3", type: "message", text: "Имя: {name}" }],
        },
      ],
      connections: [{ id: "e1", fromId: "b2", toId: "s1", fromPort: "out", toPort: "in" }],
    };
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/dialog");
    await engine.sendText(flow, "Кот");
    expect(engine.getSnapshot().step).toBe("name");
    expect(botTexts(engine.getSnapshot())).toContain("Имя: Кот");
  });

  it("goto jumps to another command and back stops at depth cap", async () => {
    const flow = makeFlow([
      cmd("start", "command", [{ id: bid(), type: "goto", command: "after" }]),
      cmd("after", "command", [{ id: bid(), type: "message", text: "после прыжка" }]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toContain("после прыжка");
  });

  it("goto runs the blocks connected to the target command", async () => {
    const flow: Flow = {
      ...makeFlow([
        cmd("start", "command", [{ id: bid(), type: "goto", command: "after" }]),
        cmd("after", "command", []),
      ]),
      standaloneBlocks: [{ id: "s1", type: "message", text: "из связи" }],
      connections: [{ id: "e1", fromId: "c_after", toId: "s1", fromPort: "out", toPort: "in" }],
    };
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toContain("из связи");
  });

  it("db blocks round-trip through the in-memory store", async () => {
    const flow = makeFlow(
      [
        cmd("ins", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "users",
            values: [{ column: "name", value: "Женя" }],
          },
        ]),
        cmd("get", "command", [
          {
            id: bid(),
            type: "db_get",
            table: "users",
            column: "name",
            conditions: [],
            variable: "found",
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [{ name: "users", columns: [{ name: "name", type: "text" as const }] }],
        },
      ],
    );
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/ins");
    await engine.sendText(flow, "/get");
    expect(engine.getSnapshot().vars["found"]).toBe("Женя");
  });

  it("inline callback buttons produce an explanatory note, url buttons do not press", async () => {
    const flow = makeFlow([
      cmd("kb", "command", [
        {
          id: bid(),
          type: "buttons",
          text: "Выбери",
          buttons: [
            { label: "Жми", kind: "callback", value: "pay" },
            { label: "Сайт", kind: "url", value: "https://example.com" },
          ],
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/kb");
    const msg = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.buttons);
    expect(msg).toBeDefined();
    const id = msg!.id;
    await engine.pressInline(flow, id, 1); // url — no-op
    await engine.pressInline(flow, id, 0); // callback — no handler in the flow, so a note explains nothing is wired
    const notes = engine.getSnapshot().feed.filter((f) => f.kind === "note");
    expect(notes.length).toBe(1);
    expect(notes[0]!.kind === "note" && notes[0]!.text).toContain("Жми");
  });

  it("callback buttons dispatch to a callback trigger matching the callback_data", async () => {
    const flow = makeFlow([
      cmd("kb", "command", [
        {
          id: bid(),
          type: "buttons",
          text: "Выбери",
          buttons: [{ label: "Оплатить", kind: "callback", value: "pay" }],
        },
      ]),
      cmd("pay", "callback", [{ id: bid(), type: "message", text: "Принято" }]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/kb");
    const msg = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.buttons);
    expect(msg).toBeDefined();
    await engine.pressInline(flow, msg!.id, 0);
    const texts = engine
      .getSnapshot()
      .feed.filter((f) => f.kind === "bot")
      .map((f) => f.text);
    expect(texts).toContain("Принято");
  });

  it("a select menu stores the picked option in a variable (Discord)", async () => {
    const flow = makeFlow([
      cmd("size", "command", [
        {
          id: bid(),
          type: "select_menu",
          text: "Выбери размер",
          placeholder: "Размер",
          options: ["S", "M", "L"],
          variable: "size",
        },
        { id: bid(), type: "message", text: "Размер: {size}" },
      ]),
    ]);
    const engine = freshEngine(flow, "discord");
    await engine.sendText(flow, "/size");
    const msg = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.select);
    expect(msg).toBeDefined();
    expect(msg!.kind === "bot" && msg!.select?.picked).toBe(null);
    engine.pressSelect(msg!.id, 2);
    expect(engine.getSnapshot().vars["size"]).toBe("L");
    const after = engine.getSnapshot().feed.find((f) => f.id === msg!.id);
    expect(after?.kind === "bot" && after.select?.picked).toBe(2);
    // Picking again overwrites the variable.
    engine.pressSelect(msg!.id, 0);
    expect(engine.getSnapshot().vars["size"]).toBe("S");
    // A selection without a variable still records the pick but stores nothing.
    const flow2 = makeFlow([
      cmd("plain", "command", [
        {
          id: bid(),
          type: "select_menu",
          text: "Выбери",
          placeholder: "",
          options: ["A", "B"],
          variable: "",
        },
      ]),
    ]);
    const engine2 = freshEngine(flow2, "discord");
    await engine2.sendText(flow2, "/plain");
    const msg2 = engine2.getSnapshot().feed.find((f) => f.kind === "bot" && f.select);
    engine2.pressSelect(msg2!.id, 1);
    expect(engine2.getSnapshot().vars[""]).toBeUndefined();
    const picked2 = engine2.getSnapshot().feed.find((f) => f.id === msg2!.id);
    expect(picked2?.kind === "bot" && picked2.select?.picked).toBe(1);
  });

  it("voting in a quiz records the vote and reports correctness", async () => {
    const flow = makeFlow([
      cmd("quiz", "command", [
        {
          id: bid(),
          type: "quiz",
          question: "2+2?",
          options: ["3", "4"],
          correct: 1,
          explanation: "Базовая арифметика",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/quiz");
    const quiz = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.poll);
    expect(quiz).toBeDefined();
    engine.votePoll(quiz!.id, 1);
    const after = engine.getSnapshot().feed.find((f) => f.id === quiz!.id);
    expect(after?.kind === "bot" && after.poll?.voted).toBe(1);
    const ok = engine.getSnapshot().feed.some((f) => f.kind === "note" && f.text === "Верно!");
    expect(ok).toBe(true);
  });

  it("a discord sandbox skips telegram-only blocks instead of running them", async () => {
    const flow = makeFlow([
      cmd("skip", "command", [
        { id: bid(), type: "fsm_set", step: "x" },
        { id: bid(), type: "message", text: "ok" },
      ]),
    ]);
    const engine = freshEngine(flow, "discord");
    await engine.sendText(flow, "/skip");
    expect(engine.getSnapshot().step).toBe(""); // not applied
    expect(botTexts(engine.getSnapshot())).toContain("ok");
  });

  it("a Stars invoice can be paid and dispatches the payment trigger", async () => {
    const flow = makeFlow([
      cmd("buy", "command", [
        {
          id: bid(),
          type: "stars_invoice",
          title: "Кофе",
          description: "Вкусный кофе",
          payload: "coffee",
          amount: 42,
        },
      ]),
      cmd("", "payment", [
        { id: bid(), type: "message", text: "Спасибо! {stars_amount} ⭐, payload {stars_payload}" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/buy");
    const invoice = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.invoice);
    expect(invoice).toBeDefined();
    expect(invoice!.kind === "bot" && invoice!.invoice?.paid).toBe(false);

    await engine.payInvoice(flow, invoice!.id);
    const snap = engine.getSnapshot();
    expect(snap.vars["stars_amount"]).toBe("42");
    expect(snap.vars["stars_payload"]).toBe("coffee");
    expect(snap.vars["stars_payer_id"]).toBe("0");
    expect(snap.vars["stars_charge_id"]).toMatch(/^sim_/);
    expect(botTexts(snap)).toContain("Спасибо! 42 ⭐, payload coffee");
    const paid = snap.feed.find((f) => f.id === invoice!.id);
    expect(paid?.kind === "bot" && paid.invoice?.paid).toBe(true);

    // A paid invoice cannot be paid again: the trigger does not run twice.
    await engine.payInvoice(flow, invoice!.id);
    expect(botTexts(engine.getSnapshot()).filter((t) => t.startsWith("Спасибо!"))).toHaveLength(1);
  });

  it("a Stars refund needs the receipt variables and marks the paid invoice", async () => {
    const flow = makeFlow([
      cmd("buy", "command", [
        {
          id: bid(),
          type: "stars_invoice",
          title: "Кофе",
          description: "",
          payload: "coffee",
          amount: 7,
        },
      ]),
      cmd("", "payment", []),
      cmd("refund", "command", [
        {
          id: bid(),
          type: "stars_refund",
          chargeVariable: "stars_charge_id",
          payerVariable: "stars_payer_id",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    // No payment yet: the refund is skipped with a warning.
    await engine.sendText(flow, "/refund");
    expect(
      engine
        .getSnapshot()
        .feed.some(
          (f) => f.kind === "note" && f.tone === "warn" && f.text.includes("Возврат пропущен"),
        ),
    ).toBe(true);

    await engine.sendText(flow, "/buy");
    const invoice = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.invoice);
    await engine.payInvoice(flow, invoice!.id);
    await engine.sendText(flow, "/refund");
    const refunded = engine.getSnapshot().feed.find((f) => f.id === invoice!.id);
    expect(refunded?.kind === "bot" && refunded.invoice?.refunded).toBe(true);
    expect(
      engine
        .getSnapshot()
        .feed.some((f) => f.kind === "note" && f.text.includes("Возвращено 7 ⭐")),
    ).toBe(true);
  });

  it("admin_if runs its blocks only for registered administrators", async () => {
    const flow = makeFlow(
      [
        cmd("secret", "command", [
          {
            id: bid(),
            type: "admin_if",
            permission: "settings",
            blocks: [{ id: bid(), type: "message", text: "секрет" }],
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "admin",
          admins: [{ userId: "777", permissions: ["broadcast", "settings"] }],
        },
      ],
    );
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/secret");
    expect(botTexts(engine.getSnapshot())).not.toContain("секрет");
    engine.testerId = "777";
    await engine.sendText(flow, "/secret");
    expect(botTexts(engine.getSnapshot())).toContain("секрет");
  });

  it("admin_if with a permission the admin lacks stays closed", async () => {
    const flow = makeFlow(
      [
        cmd("secret", "command", [
          {
            id: bid(),
            type: "admin_if",
            permission: "broadcast",
            blocks: [{ id: bid(), type: "message", text: "секрет" }],
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "admin",
          admins: [{ userId: "777", permissions: ["settings"] }],
        },
      ],
    );
    const engine = freshEngine(flow);
    engine.testerId = "777";
    await engine.sendText(flow, "/secret");
    expect(botTexts(engine.getSnapshot())).not.toContain("секрет");
  });

  it("warns when no handler matches a plain message", async () => {
    const flow = makeFlow([cmd("start", "command", [{ id: bid(), type: "message", text: "hi" }])]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "unrelated text");
    const notes = engine.getSnapshot().feed.filter((f) => f.kind === "note");
    expect(notes.length).toBeGreaterThan(0);
  });

  it("stops a runaway goto chain at the depth cap", async () => {
    const flow = makeFlow([cmd("loop", "command", [{ id: bid(), type: "goto", command: "loop" }])]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/loop");
    const notes = engine.getSnapshot().feed.filter((f) => f.kind === "note");
    expect(notes.length).toBeGreaterThan(0);
  });

  it("finds admins past unrelated init blocks", async () => {
    const flow = makeFlow(
      [
        cmd("start", "command", [
          {
            id: bid(),
            type: "admin_if",
            permission: "settings",
            blocks: [{ id: bid(), type: "message", text: "secret" }],
          },
        ]),
      ],
      [
        { id: bid(), type: "db_init", tables: [] },
        { id: bid(), type: "admin", admins: [{ userId: "777", permissions: ["settings"] }] },
        { id: bid(), type: "commands_menu", all: true, commands: [] },
      ],
    );
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.testerId = "777";
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toContain("secret");
  });

  it("runs the fsm_if branch once the user reached the step", async () => {
    const flow = makeFlow([
      cmd("start", "command", [
        { id: bid(), type: "fsm_set", step: "waiting" },
        {
          id: bid(),
          type: "fsm_if",
          step: "waiting",
          blocks: [{ id: bid(), type: "message", text: "on step" }],
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    expect(botTexts(engine.getSnapshot())).toContain("on step");
  });

  it("payment handlers that ask for input suspend without hanging the tester", async () => {
    const flow = makeFlow([
      cmd("paid", "payment", [{ id: bid(), type: "ask", text: "email?", variable: "email" }]),
      cmd("buy", "command", [
        {
          id: bid(),
          type: "stars_invoice",
          title: "T",
          description: "D",
          payload: "p",
          amount: 5,
        } as Block,
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/buy");
    const invoice = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.invoice);
    expect(invoice).toBeTruthy();
    await expect(engine.payInvoice(flow, invoice!.id)).resolves.toBeUndefined();
  });

  it("commands_menu stores command ids and shows their names", () => {
    const flow = makeFlow(
      [cmd("start", "command", []), cmd("help", "command", [])],
      [{ id: bid(), type: "commands_menu", all: false, commands: ["c_help"] }],
    );
    const engine = freshEngine(flow);
    const notes = engine
      .getSnapshot()
      .feed.filter((f) => f.kind === "note")
      .map((f) => (f.kind === "note" ? f.text : ""));
    expect(notes.some((n) => n.includes("/help"))).toBe(true);
    expect(notes.some((n) => n.includes("/start"))).toBe(false);
  });
});
