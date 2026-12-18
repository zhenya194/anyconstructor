import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import { blockSupportedOn, initBlockSupportedOn, parseFlow, type Platform } from "@/lib/flow";
import {
  BUILTIN_TEMPLATE_IDS,
  MAX_TEMPLATE_FEATURES,
  MARKETPLACE_TEMPLATE_IDS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_IDS,
  builtinMarketplaceTemplates,
  builtinTemplateId,
  builtinTemplateRef,
  marketplaceTemplateCategory,
  customTemplateKey,
  isTemplateChoice,
  isTemplateId,
  marketplaceTemplatePlatforms,
  MAX_REVIEW_COMMENT,
  parseReviewComment,
  parseReviewRating,
  parseTemplateFeatures,
  templateFlow,
  templateOutline,
  templateReviewKey,
  sortMarketplaceTemplates,
} from "@/lib/templates";

const PLATFORMS: Platform[] = ["telegram", "discord"];

describe("creation templates", () => {
  it("offers only the empty and base templates in the create form", () => {
    expect([...TEMPLATE_IDS]).toEqual(["empty", "base"]);
    expect(isTemplateId("empty")).toBe(true);
    expect(isTemplateId("quiz")).toBe(true);
    expect(isTemplateId("clinic")).toBe(false);
    expect(isTemplateId(undefined)).toBe(false);
    expect(BUILTIN_TEMPLATE_IDS).toEqual([...TEMPLATE_IDS, ...MARKETPLACE_TEMPLATE_IDS]);
  });

  it("publishes quiz, support and three more built-in templates in the marketplace", () => {
    expect([...MARKETPLACE_TEMPLATE_IDS]).toEqual(["quiz", "support", "faq", "feedback", "orders"]);
    const entries = builtinMarketplaceTemplates();
    expect(entries).toHaveLength(MARKETPLACE_TEMPLATE_IDS.length);
    for (const entry of entries) {
      expect(builtinTemplateRef(entry.id)).toEqual({ template: entry.template, platform: null });
    }
    expect(builtinTemplateRef("quiz")).toBeNull();
    expect(builtinTemplateRef("builtin:quiz:web")).toBeNull();
    expect(builtinTemplateRef("builtin:clinic:telegram")).toBeNull();
    expect(builtinTemplateRef("builtin:")).toBeNull();
    expect(builtinTemplateRef("builtin:quiz:discord:extra")).toBeNull();
    // Old platform-bound links keep resolving.
    expect(builtinTemplateRef("builtin:quiz:telegram")).toEqual({
      template: "quiz",
      platform: "telegram",
    });
  });

  it("puts every marketplace template into a category", () => {
    for (const template of MARKETPLACE_TEMPLATE_IDS) {
      const category = marketplaceTemplateCategory(builtinTemplateId(template));
      expect(TEMPLATE_CATEGORIES).toContain(category);
    }
    expect(marketplaceTemplateCategory(builtinTemplateId("quiz"))).toBe("engagement");
    expect(marketplaceTemplateCategory(builtinTemplateId("faq"))).toBe("support");
    expect(marketplaceTemplateCategory(builtinTemplateId("orders"))).toBe("commerce");
    // User-saved public templates are grouped as community templates.
    expect(marketplaceTemplateCategory("3f1c9a2e-template")).toBe("community");
  });

  it("normalizes review keys and validates review input", () => {
    // Old platform-bound links share the review thread of the single card.
    expect(templateReviewKey("builtin:quiz:telegram")).toBe("builtin:quiz");
    expect(templateReviewKey("builtin:quiz")).toBe("builtin:quiz");
    expect(templateReviewKey("custom-1")).toBe("custom-1");

    expect(parseReviewRating(1)).toBe(1);
    expect(parseReviewRating(5)).toBe(5);
    expect(parseReviewRating(0)).toBeNull();
    expect(parseReviewRating(6)).toBeNull();
    expect(parseReviewRating(3.5)).toBeNull();
    expect(parseReviewRating("5")).toBeNull();
    expect(parseReviewRating(undefined)).toBeNull();

    expect(parseReviewComment("  nice  ")).toBe("nice");
    expect(parseReviewComment("x".repeat(MAX_REVIEW_COMMENT + 10))).toHaveLength(
      MAX_REVIEW_COMMENT,
    );
    expect(parseReviewComment(42)).toBe("");
  });

  it("offers built-in and user-saved templates for both platforms", () => {
    expect(marketplaceTemplatePlatforms("builtin:quiz")).toEqual(["telegram", "discord"]);
    expect(marketplaceTemplatePlatforms("3f1c9a2e-template")).toEqual(["telegram", "discord"]);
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
    for (const id of BUILTIN_TEMPLATE_IDS) {
      if (id === "empty") continue;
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

  it("empty template starts with a completely blank flow", () => {
    for (const platform of PLATFORMS) {
      const flow = parseFlow(templateFlow("empty", platform));
      expect(flow.commands).toEqual([]);
      expect(flow.init).toEqual([]);
      const files = generateBotFiles("Empty", flow, "single", platform);
      expect(files["bot.py"]).toBeDefined();
    }
  });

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

  it("localizes the base template greeting and command description", () => {
    const ru = parseFlow(templateFlow("base", "telegram", "ru"));
    const start = ru.commands.find((c) => c.name === "start")!;
    expect(start.description).toBe("Приветствие");
    expect(start.blocks).toEqual([
      { id: expect.any(String), type: "message", text: "Привет! Бот готов к работе." },
    ]);

    const de = parseFlow(templateFlow("base", "telegram", "de"));
    expect(de.commands[0]!.description).toBe("Begrüßung");
  });

  it("falls back to English copy for an unknown locale", () => {
    const flow = parseFlow(templateFlow("base", "telegram", "xx" as never));
    const start = flow.commands.find((c) => c.name === "start")!;
    expect(start.description).toBe("Greeting");
    expect(start.blocks).toEqual([{ id: expect.any(String), type: "message", text: "Hello!" }]);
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
    const flow = parseFlow(templateFlow("support", "telegram", "ru"));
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

  it("localizes the marketplace template content for the chosen locale", () => {
    const de = parseFlow(templateFlow("quiz", "telegram", "de"));
    expect(de.commands.find((c) => c.trigger === "message")?.name).toBe("mehr");
    expect(de.commands[0]!.description).toBe("Quiz starten");

    const en = parseFlow(templateFlow("faq", "telegram", "en"));
    expect(en.commands.some((c) => c.trigger === "message" && c.name === "delivery")).toBe(true);
    expect(en.commands[0]!.description).toBe("List of questions");

    const ja = parseFlow(templateFlow("orders", "telegram", "ja"));
    expect(ja.commands.some((c) => c.trigger === "message" && c.name === "注文")).toBe(true);

    const fr = parseFlow(templateFlow("feedback", "telegram", "fr"));
    expect(fr.commands[0]!.description).toBe("Laisser un avis");
  });

  it("derives the commands and blocks of a flow for the template page", () => {
    const flow = parseFlow(templateFlow("support", "telegram"));
    const outline = templateOutline(flow);

    expect(outline.commands).toHaveLength(flow.commands.length);
    expect(outline.commands[0]).toMatchObject({ trigger: "command", name: "start" });
    expect(outline.commands[0]!.blocks).toContain("ask");
    expect(outline.commands[0]!.blocks).toContain("db_insert");
    expect(outline.init).toContain("db_init");
    expect(outline.standalone).toEqual([]);
  });

  it("flattens blocks nested in containers into the outline", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "admin_if",
              permission: "settings",
              blocks: [{ id: "b2", type: "message", text: "hi" }],
            },
          ],
        },
      ],
    });
    expect(templateOutline(flow).commands[0]!.blocks).toEqual(["admin_if", "message"]);
  });

  it("cleans the template feature list", () => {
    expect(parseTemplateFeatures(["  A  ", "A", "B", "", 42])).toEqual(["A", "B"]);
    expect(parseTemplateFeatures("A")).toEqual([]);
    expect(parseTemplateFeatures(Array.from({ length: 20 }, (_, i) => `f${i}`))).toHaveLength(
      MAX_TEMPLATE_FEATURES,
    );
  });
});

describe("template guards", () => {
  it("sorts marketplace templates by rating and by newest", () => {
    const items = [
      { id: "old", rating: 4.8, ratingCount: 3, created_at: "2026-01-01T00:00:00.000Z" },
      { id: "new", rating: 2, ratingCount: 1, created_at: "2026-03-01T00:00:00.000Z" },
      { id: "top", rating: 4.8, ratingCount: 9, created_at: "2026-02-01T00:00:00.000Z" },
      { id: "builtin", rating: 0, ratingCount: 0, created_at: "" },
    ];
    expect(sortMarketplaceTemplates(items, "default").map((t) => t.id)).toEqual([
      "old",
      "new",
      "top",
      "builtin",
    ]);
    expect(sortMarketplaceTemplates(items, "rating").map((t) => t.id)).toEqual([
      "top",
      "old",
      "new",
      "builtin",
    ]);
    expect(sortMarketplaceTemplates(items, "newest").map((t) => t.id)).toEqual([
      "new",
      "top",
      "old",
      "builtin",
    ]);
    // The input list is not mutated.
    expect(items.map((t) => t.id)).toEqual(["old", "new", "top", "builtin"]);
  });

  it("recognises categories and statuses", async () => {
    const { isTemplateCategory, parseTemplateStatus } = await import("@/lib/templates");
    expect(isTemplateCategory("commerce")).toBe(true);
    expect(isTemplateCategory("nope")).toBe(false);
    expect(parseTemplateStatus("approved")).toBe("approved");
    expect(parseTemplateStatus("rejected")).toBe("rejected");
    expect(parseTemplateStatus("approved ")).toBe("approved");
    expect(parseTemplateStatus(null)).toBe("approved");
    expect(parseTemplateStatus("pending")).toBe("pending");
  });
});
