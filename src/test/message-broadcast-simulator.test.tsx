import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import type { Block, CommandBlock, Flow, MessageBlock, TriggerKind } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";
import { PreviewBlock } from "@/components/editor/PreviewBlock";

let seq = 0;
const bid = () => `b${++seq}`;

function cmd(name: string, trigger: TriggerKind, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger, name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[], init: Flow["init"] = []): Flow {
  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

const notes = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "note");
const bots = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "bot");

const dbInit = {
  id: bid(),
  type: "db_init" as const,
  tables: [{ name: "users", columns: [{ name: "tg_id", type: "integer" as const }] }],
};

describe("FlowSimulator: scheduled message blocks", () => {
  it("does not send a scheduled message immediately and explains why", async () => {
    const flow = makeFlow([
      cmd("start", "command", [
        {
          id: bid(),
          type: "message",
          text: "Утренняя рассылка",
          schedule: { kind: "daily", time: "09:00" },
        } satisfies MessageBlock,
      ]),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    expect(bots(engine)).toHaveLength(0);
    expect(notes(engine).map((n) => (n.kind === "note" ? n.text : ""))).toEqual(
      expect.arrayContaining([expect.stringContaining("09:00")]),
    );
  });

  it("labels weekly and interval schedules in the skip note", async () => {
    const flow = makeFlow([
      cmd("start", "command", [
        {
          id: bid(),
          type: "message",
          text: "Недельная",
          schedule: { kind: "weekly", weekday: 0, time: "10:00" },
        } satisfies MessageBlock,
        {
          id: bid(),
          type: "message",
          text: "Интервал",
          schedule: { kind: "interval", everyMinutes: 30 },
        } satisfies MessageBlock,
      ]),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    const texts = notes(engine).map((n) => (n.kind === "note" ? n.text : ""));
    expect(texts.join("\n")).toContain("понедельник");
    expect(texts.join("\n")).toContain("30");
    expect(bots(engine)).toHaveLength(0);
  });
});

describe("FlowSimulator: broadcast message blocks", () => {
  it("shows the message once and notes the recipient count from the table", async () => {
    const flow = makeFlow(
      [
        cmd("ins", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "users",
            values: [{ column: "tg_id", value: "111" }],
          },
          {
            id: bid(),
            type: "db_insert",
            table: "users",
            values: [{ column: "tg_id", value: "222" }],
          },
        ]),
        cmd("go", "command", [
          {
            id: bid(),
            type: "message",
            text: "Всем привет!",
            recipients: "all",
            broadcastTable: "users",
            broadcastColumn: "tg_id",
          } satisfies MessageBlock,
        ]),
      ],
      [dbInit],
    );
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/ins");
    await engine.sendText(flow, "/go");
    const botTexts = bots(engine).map((b) => (b.kind === "bot" ? b.text : ""));
    expect(botTexts).toEqual(["Всем привет!"]);
    const texts = notes(engine).map((n) => (n.kind === "note" ? n.text : ""));
    expect(texts.join("\n")).toContain("users.tg_id");
  });

  it("does not send when the broadcast table is empty or missing", async () => {
    const flow = makeFlow(
      [
        cmd("go", "command", [
          {
            id: bid(),
            type: "message",
            text: "Всем привет!",
            recipients: "all",
            broadcastTable: "users",
            broadcastColumn: "tg_id",
          } satisfies MessageBlock,
        ]),
      ],
      [dbInit],
    );
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/go");
    expect(bots(engine)).toHaveLength(0);
    const texts = notes(engine).map((n) => (n.kind === "note" ? n.text : ""));
    expect(texts.join("\n")).toContain("users");
  });

  it("ordinary current-recipient message still sends exactly once", async () => {
    const flow = makeFlow([
      cmd("start", "command", [{ id: bid(), type: "message", text: "hi" } satisfies MessageBlock]),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    expect(bots(engine).map((b) => (b.kind === "bot" ? b.text : ""))).toEqual(["hi"]);
  });
});

describe("PreviewBlock: scheduled/broadcast message", () => {
  const preview = (b: MessageBlock) =>
    render(
      <LocaleProvider initialLocale="ru">
        <PreviewBlock b={b} />
      </LocaleProvider>,
    );

  it("shows broadcast target and schedule label", () => {
    const { container } = preview({
      id: "p1",
      type: "message",
      text: "hi",
      recipients: "all",
      broadcastTable: "users",
      broadcastColumn: "tg_id",
      schedule: { kind: "daily", time: "09:00" },
    });
    expect(container.textContent).toContain("users.tg_id");
    expect(container.textContent).toContain("09:00");
  });

  it("shows weekly weekday name", () => {
    const { container } = preview({
      id: "p2",
      type: "message",
      text: "hi",
      schedule: { kind: "weekly", weekday: 2, time: "12:00" },
    });
    expect(container.textContent).toContain("среда");
  });
});
