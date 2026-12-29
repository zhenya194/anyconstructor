import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

vi.mock("@/lib/db.server", () => ({
  getBotForWidget: vi.fn(),
  getBot: vi.fn(),
  currentSessionUser: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { LOCALES } from "@/lib/i18n";
import { parseWidgetLocale, widgetCopy } from "@/lib/i18n/widget-copy";
import {
  copyText,
  getPublicWidget,
  getWidgetPreview,
  widgetEmbedSnippet,
  type WidgetBot,
} from "@/lib/widget";

const flow = { commands: [] };
const discordBot = {
  id: "b1",
  user_id: "u1",
  name: "Shop bot",
  platform: "discord",
  username: null,
  flow,
  is_active: false,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  role: "owner" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("widget copy", () => {
  it("localizes the badge in every supported locale", () => {
    const badges = LOCALES.map(({ code }) => widgetCopy(code).badge);
    expect(new Set(badges).size).toBe(LOCALES.length);
    expect(widgetCopy("en").badge).toBe("Made with AnyConstructor");
    expect(widgetCopy("ru").badge).toBe("Сделано на AnyConstructor");
    expect(widgetCopy("de").badge).toBe("Erstellt mit AnyConstructor");
    expect(widgetCopy("ru").noAccessTitle).toBe("У вас нет доступа");
  });

  it("falls back to English when the locale is unknown", () => {
    expect(widgetCopy("xx").badge).toBe(widgetCopy("en").badge);
    expect(widgetCopy(null).badge).toBe(widgetCopy("en").badge);
    expect(widgetCopy(undefined).open).toBe("Open");
  });

  it("shows the bot name in the preview heading", () => {
    expect(widgetCopy("ru").previewTitle("Магазин")).toBe("Предпросмотр бота «Магазин»");
    expect(widgetCopy("en").previewTitle(" Helper ")).toBe("Bot preview «Helper»");
    expect(widgetCopy("ru").previewTitle("   ")).toBe("Предпросмотр бота");
    expect(widgetCopy("ru").previewTitle("")).toBe("Предпросмотр бота");
  });

  it("parses only supported locale tags from the embed URL", () => {
    expect(parseWidgetLocale(" RU ")).toBe("ru");
    expect(parseWidgetLocale("de")).toBe("de");
    expect(parseWidgetLocale("xx")).toBeNull();
    expect(parseWidgetLocale(null)).toBeNull();
    expect(parseWidgetLocale(42)).toBeNull();
  });
});

describe("widget embed snippet", () => {
  it("builds an iframe pointing to the public widget with the chosen locale", () => {
    const html = widgetEmbedSnippet("https://app.test/", "bot-1", "ru");
    expect(html).toContain("<iframe ");
    expect(html).toContain('src="https://app.test/embed/bot-1?locale=ru"');
    expect(html).toContain('width="380"');
    expect(html).toContain('height="600"');
    expect(html).toContain("</iframe>");
  });

  it("encodes ids, omits the locale when absent and escapes attribute characters", () => {
    expect(widgetEmbedSnippet("https://app.test", "a b")).toContain(
      'src="https://app.test/embed/a%20b"',
    );
    const html = widgetEmbedSnippet('https://app.test/"<x>', "b1", "en");
    expect(html).toContain("&quot;&lt;x&gt;");
    expect(html).not.toContain('"<x>');
  });
});

describe("widget clipboard helper", () => {
  it("writes text through the Clipboard API", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await copyText("<iframe></iframe>");
    expect(writeText).toHaveBeenCalledWith("<iframe></iframe>");
  });
});

describe("getPublicWidget server function", () => {
  it("returns the public bot shape and normalizes its platform", async () => {
    vi.mocked(db.getBotForWidget).mockReturnValue(discordBot as never);

    const discord = await callServerFn<WidgetBot | null>(getPublicWidget, { id: "b1" });
    expect(discord).toMatchObject({ id: "b1", name: "Shop bot", platform: "discord" });
    expect(discord?.platform).toBe("discord");

    vi.mocked(db.getBotForWidget).mockReturnValue({
      ...discordBot,
      platform: "telegram",
    } as never);
    const telegram = await callServerFn<WidgetBot | null>(getPublicWidget, { id: "b1" });
    expect(telegram?.platform).toBe("telegram");
  });

  it("returns null for a missing bot and rejects an empty id", async () => {
    vi.mocked(db.getBotForWidget).mockReturnValue(null);
    expect(await callServerFn(getPublicWidget, { id: "missing" })).toBeNull();
    expect(await errorCodeOf(getPublicWidget, {})).toBe("invalidBotId");
    expect(await errorCodeOf(getPublicWidget, { id: "" })).toBe("invalidBotId");
    expect(await errorCodeOf(getPublicWidget, null)).toBe("invalidBotId");
  });
});

describe("getWidgetPreview server function", () => {
  it("returns null for guests and for users without project access", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await callServerFn(getWidgetPreview, { id: "b1" })).toBeNull();
    expect(db.getBot).not.toHaveBeenCalled();

    vi.mocked(db.currentSessionUser).mockReturnValue({ id: "u2" } as never);
    vi.mocked(db.getBot).mockReturnValue(null);
    expect(await callServerFn(getWidgetPreview, { id: "b1" })).toBeNull();
    expect(db.getBot).toHaveBeenCalledWith("u2", "b1");
  });

  it("returns the flow to the owner or a collaborator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue({ id: "u2" } as never);
    vi.mocked(db.getBot).mockReturnValue({ ...discordBot, role: "viewer" } as never);

    const preview = await callServerFn<WidgetBot | null>(getWidgetPreview, { id: "b1" });
    expect(preview).toMatchObject({ id: "b1", name: "Shop bot", platform: "discord" });
    expect(await errorCodeOf(getWidgetPreview, { id: "" })).toBe("invalidBotId");
  });
});
