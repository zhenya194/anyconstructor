import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import { blockSupportedOn, initBlockSupportedOn, parseFlow, type Platform } from "@/lib/flow";
import {
  TEMPLATE_IDS,
  customTemplateKey,
  isTemplateChoice,
  isTemplateId,
  templateFlow,
} from "@/lib/templates";

const PLATFORMS: Platform[] = ["telegram", "discord"];

describe("creation templates", () => {
  it("exposes exactly quiz, support and base", () => {
    expect([...TEMPLATE_IDS]).toEqual(["quiz", "support", "base"]);
    expect(isTemplateId("quiz")).toBe(true);
    expect(isTemplateId("clinic")).toBe(false);
    expect(isTemplateId(undefined)).toBe(false);
  });

  it("separates built-in templates from user-saved ones", () => {
    expect(isTemplateChoice("quiz")).toBe(true);
    expect(isTemplateChoice("custom:abc")).toBe(true);
    expect(isTemplateChoice("custom:")).toBe(false);
    expect(isTemplateChoice(42)).toBe(false);
    expect(customTemplateKey("custom:abc")).toBe("abc");
    expect(customTemplateKey("base")).toBeNull();
  });

  for (const platform of PLATFORMS) {
    for (const id of TEMPLATE_IDS) {
      it(`${id} template (${platform}) parses, fits the platform and generates code`, () => {
        const flow = parseFlow(templateFlow(id, platform));

        expect(flow.commands.length).toBeGreaterThan(0);
        const names = flow.commands.map((c) => c.name);
        expect(names.every((n) => n.length > 0)).toBe(true);
        expect(new Set(names).size).toBe(names.length);
        expect(flow.commands.some((c) => c.name === "start" && c.trigger === "command")).toBe(true);

        for (const c of flow.commands) {
          for (const b of c.blocks) expect(blockSupportedOn(b.type, platform)).toBe(true);
        }
        for (const b of flow.init) expect(initBlockSupportedOn(b.type, platform)).toBe(true);

        const files = generateBotFiles("Template bot", flow, "single", platform);
        expect(files["bot.py"]).toBeDefined();
        expect(files["README.md"]).toBeDefined();
      });
    }
  }

  it("base template is almost empty: /start says Hello! plus DB init and menu", () => {
    const flow = parseFlow(templateFlow("base", "telegram"));
    expect(flow.commands).toHaveLength(1);
    const start = flow.commands[0]!;
    expect(start.trigger).toBe("command");
    expect(start.name).toBe("start");
    expect(start.blocks).toEqual([{ id: expect.any(String), type: "message", text: "Hello!" }]);

    const dbInit = flow.init.find((b) => b.type === "db_init");
    expect(dbInit).toBeDefined();
    if (dbInit?.type === "db_init") expect(dbInit.tables[0]?.name).toBe("users");
    expect(flow.init.some((b) => b.type === "commands_menu")).toBe(true);

    const files = generateBotFiles("Base", flow, "single", "telegram");
    expect(files["bot.py"]).toContain("Hello!");
    expect(files["bot.py"]).toContain("init_db()");
  });

  it("discord base template skips the Telegram command menu", () => {
    const flow = parseFlow(templateFlow("base", "discord"));
    expect(flow.init.some((b) => b.type === "commands_menu")).toBe(false);
    expect(flow.init.some((b) => b.type === "db_init")).toBe(true);
  });

  it("quiz template uses quiz polls on Telegram and polls on Discord", () => {
    const tg = parseFlow(templateFlow("quiz", "telegram"));
    const dc = parseFlow(templateFlow("quiz", "discord"));
    expect(tg.commands.flatMap((c) => c.blocks).some((b) => b.type === "quiz")).toBe(true);
    expect(dc.commands.flatMap((c) => c.blocks).some((b) => b.type === "poll")).toBe(true);
    expect(dc.commands.flatMap((c) => c.blocks).some((b) => b.type === "quiz")).toBe(false);
  });

  it("support template asks for the problem and saves it to the tickets table", () => {
    const flow = parseFlow(templateFlow("support", "telegram"));
    const start = flow.commands.find((c) => c.name === "start")!;
    expect(start.blocks.some((b) => b.type === "ask")).toBe(true);
    const insert = start.blocks.find((b) => b.type === "db_insert");
    expect(insert).toMatchObject({
      table: "tickets",
      values: [{ column: "message", value: "{problem}" }],
    });

    const dbInit = flow.init.find((b) => b.type === "db_init");
    expect(dbInit).toMatchObject({ tables: [{ name: "tickets" }] });
    expect(flow.commands.some((c) => c.trigger === "message" && c.name === "оператор")).toBe(true);
  });
});
