import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import type { Block, CommandBlock, Flow, InitBlock, MessageBlock } from "@/lib/flow";

const cmd = (
  name: string,
  blocks: Block[],
  trigger: "command" | "message" | "callback" = "command",
): CommandBlock => ({
  id: `id-${name}`,
  trigger,
  name,
  description: "",
  blocks,
});

const flow = (commands: CommandBlock[], init: InitBlock[] = []): Flow => ({
  commands,
  init,
  layout: {},
  initPos: { c: 0, r: 0 },
});

const dbInit: InitBlock = {
  id: "init-db",
  type: "db_init",
  tables: [{ name: "users", columns: [{ name: "tg_id", type: "integer" }] }],
};

const broadcastMsg = (over: Partial<MessageBlock> = {}): MessageBlock => ({
  id: "m-broadcast",
  type: "message",
  text: "Новости для всех!",
  recipients: "all",
  broadcastTable: "users",
  broadcastColumn: "tg_id",
  ...over,
});

const scheduledMsg = (over: Partial<MessageBlock> = {}): MessageBlock => ({
  id: "m-scheduled",
  type: "message",
  text: "Утренняя рассылка",
  recipients: "all",
  broadcastTable: "users",
  broadcastColumn: "tg_id",
  schedule: { kind: "daily", time: "09:00" },
  ...over,
});

const allCode = (files: Record<string, string>) => Object.values(files).join("\n");

describe("Telegram broadcast/schedule codegen", () => {
  it("single-file: broadcast loops db_fetch_all and sends via bot.send_message", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [broadcastMsg()])], [dbInit]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("def db_fetch_all");
    expect(py).toContain('db_fetch_all("SELECT \\"tg_id\\" FROM \\"users\\"")');
    expect(py).toContain(".bot.send_message(");
    expect(py).toContain("tg_id");
  });

  it("single-file: scheduled broadcast emits background job and suppresses immediate send", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [scheduledMsg()])], [dbInit]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("import datetime");
    expect(py).toContain("def _seconds_until_next_run");
    expect(py).toContain("async def _scheduled_0(bot)");
    expect(py).toContain('await asyncio.sleep(_seconds_until_next_run("daily", "09:00", 0, 0))');
    expect(py).toContain("asyncio.create_task(_scheduled_0(bot))");
    // The handler itself must not send immediately — only the comment remains.
    const handlerStart = py.indexOf("async def run_start");
    expect(handlerStart).toBeGreaterThan(-1);
    expect(py.slice(handlerStart)).toContain("# по расписанию");
    expect(py).not.toContain('await message.answer(fmt("Утренняя рассылка"');
  });

  it("single-file: weekly and interval schedules pass weekday/everyMinutes args", () => {
    const weekly = scheduledMsg({
      id: "m-weekly",
      schedule: { kind: "weekly", weekday: 4, time: "18:30" },
    });
    const interval = scheduledMsg({
      id: "m-interval",
      schedule: { kind: "interval", everyMinutes: 45 },
    });
    const files = generateBotFiles(
      "demo",
      flow(
        [
          cmd("start", [
            { id: "m-plain", type: "message", text: "hi" } satisfies MessageBlock,
            weekly,
            interval,
          ]),
        ],
        [dbInit],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("async def _scheduled_0(bot)");
    expect(py).toContain("async def _scheduled_1(bot)");
    expect(py).toContain('_seconds_until_next_run("weekly", "18:30", 4, 0)');
    expect(py).toContain('_seconds_until_next_run("interval", "09:00", 0, 45)');
    expect(py).toContain("asyncio.create_task(_scheduled_0(bot))");
    expect(py).toContain("asyncio.create_task(_scheduled_1(bot))");
  });

  it("multi-file: scheduled job lives in main.py and handler module imports db_fetch_all", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [scheduledMsg()])], [dbInit]),
      "multi",
    );
    expect(allCode(files)).toContain("async def _scheduled_0(bot)");
    expect(files["main.py"]).toContain("asyncio.create_task(_scheduled_0(bot))");
    expect(files["main.py"]).toContain("def _seconds_until_next_run");
    expect(files["handlers/h_start.py"]).toContain("db_fetch_all");
    expect(files["db.py"]).toContain("def db_fetch_all");
  });

  it("plain message without schedule/broadcast stays a normal current-user send", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [{ id: "m1", type: "message", text: "hi" } satisfies MessageBlock])]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).not.toContain("_scheduled_");
    expect(py).not.toContain("db_fetch_all");
  });

  it("scheduled block without broadcast recipients still gets a job guarded by pass/comment", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "m-sched-only",
            type: "message",
            text: "тихо",
            schedule: { kind: "daily", time: "07:15" },
          } satisfies MessageBlock,
        ]),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("async def _scheduled_0(bot)");
    expect(py).toContain("_seconds_until_next_run");
  });
});

describe("Discord broadcast/schedule codegen", () => {
  it("single-file: broadcast DMs every user via fetch_user", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [broadcastMsg()])], [dbInit]),
      "single",
      "discord",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("def db_fetch_all");
    expect(py).toContain('db_fetch_all("SELECT \\"tg_id\\" FROM \\"users\\"")');
    expect(py).toContain("await bot.fetch_user(int(_tgt[0]))");
    expect(py).toContain("await _user.send(");
  });

  it("single-file: scheduled broadcast starts job once in on_ready and suppresses immediate send", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [scheduledMsg()])], [dbInit]),
      "single",
      "discord",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("import datetime");
    expect(py).toContain("def _seconds_until_next_run");
    expect(py).toContain("async def _scheduled_0(bot)");
    expect(py).toContain("asyncio.create_task(_scheduled_0(bot))");
    expect(py).toContain("_SCHEDULED_STARTED");
    expect(py).toContain("# по расписанию");
    expect(py).not.toContain('await message.channel.send("Утренняя рассылка")');
  });

  it("multi-file: bot reference injected into handler modules for DM broadcast", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [scheduledMsg()])], [dbInit]),
      "multi",
      "discord",
    );
    const code = allCode(files);
    expect(code).toContain("async def _scheduled_0(bot)");
    expect(code).toContain("asyncio.create_task(_scheduled_0(bot))");
    expect(code).toContain("await bot.fetch_user(int(_tgt[0]))");
    expect(files["main.py"]).toContain("from db import db_fetch_all");
    expect(files["db.py"]).toContain("def db_fetch_all");
  });
});
