import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  header: undefined as string | undefined,
  db: {
    getAppSetting: vi.fn(),
    saveAppSetting: vi.fn(),
  },
  start: {
    middleware: undefined as ((ctx: unknown) => Promise<unknown>) | undefined,
    csrfOptions: undefined as { filter?: (ctx: unknown) => boolean } | undefined,
    config: undefined as { requestMiddleware?: unknown[]; [key: string]: unknown } | undefined,
  },
}));

vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeader: (name: string) => (name === "accept-language" ? hoisted.header : undefined),
}));

vi.mock("@/lib/db.server", () => hoisted.db);

vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({
    server: (handler: (ctx: unknown) => Promise<unknown>) => {
      hoisted.start.middleware = handler;
      return { handler };
    },
  }),
  createCsrfMiddleware: (options: { filter?: (ctx: unknown) => boolean }) => {
    hoisted.start.csrfOptions = options;
    return { csrf: true };
  },
  createStart: (build: () => { requestMiddleware?: unknown[]; [key: string]: unknown }) => {
    const config = build();
    hoisted.start.config = config;
    return { config };
  },
}));

import {
  getAppSettings,
  resetAppSettingsCache,
  updateAppSettings,
} from "@/lib/app-settings.server";
import { describeError, consumeCapturedError, runWithErrorCapture } from "@/lib/error-capture";
import { renderErrorPage } from "@/lib/error-page";
import { botDataCopy } from "@/lib/i18n/bot-data-copy";
import { hostingMail } from "@/lib/i18n/hosting-mail";
import { mailStrings } from "@/lib/i18n/server-mail";
import { getLegalContent } from "@/lib/legal";
import { templateCopy } from "@/lib/template-copy";
import {
  acceptLanguageLocale,
  storedContentLocale,
  userContentLocale,
} from "@/lib/server-locale.server";

describe("legal content", () => {
  it("returns the matching document and falls back to English", () => {
    expect(getLegalContent("ru").privacy.title).not.toBe(getLegalContent("en").privacy.title);
    expect(getLegalContent("de" as never).privacy.title).toBe(getLegalContent("en").privacy.title);
    expect(getLegalContent("en").terms.sections.length).toBeGreaterThan(0);
  });
});

describe("template copy", () => {
  it("returns locale copy and an English fallback", () => {
    expect(templateCopy("ru").faq.paymentTrigger).not.toBe(templateCopy("en").faq.paymentTrigger);
    expect(templateCopy("xx" as never).faq.paymentTrigger).toBe(
      templateCopy("en").faq.paymentTrigger,
    );
    expect(templateCopy(undefined).faq.paymentTrigger).toBe(templateCopy("en").faq.paymentTrigger);
    expect(templateCopy(null).feedback.thanks).toBe(templateCopy("en").feedback.thanks);
  });
});

describe("mail strings", () => {
  it("returns the locale bundle and falls back to English", () => {
    expect(mailStrings("ru")).toBeTypeOf("object");
    expect(mailStrings("xx" as never)).toBe(mailStrings("en"));
  });
});

describe("hosting mail copy", () => {
  it("builds English and Russian messages with the detail fallback", () => {
    const english = hostingMail("en", "unhealthy", "Helper", "", "https://a.test/bot");
    expect(english.subject).toContain("Helper");
    expect(english.text).toContain("—");

    const russian = hostingMail("ru", "recovered", "Помощник", "boom", "https://a.test/bot");
    expect(russian.subject).toContain("Помощник");
    expect(russian.text).toContain("https://a.test/bot");

    const russianError = hostingMail("ru", "unhealthy", "Помощник", "boom", "https://a.test/bot");
    expect(russianError.text).toContain("boom");

    const other = hostingMail("de", "recovered", "Helper", "detail", "link");
    expect(other.subject).toBe(hostingMail("en", "recovered", "Helper", "detail", "link").subject);
    expect(hostingMail(undefined, "unhealthy", "Helper", "detail", "link").text).toContain(
      "detail",
    );
    expect(hostingMail(undefined, "unhealthy", "Helper", "detail", "link").text).not.toContain(
      "notification settings",
    );

    const withSettings = hostingMail(
      "en",
      "unhealthy",
      "Helper",
      "boom",
      "https://a.test/bot",
      "https://a.test/account#notifications",
    );
    expect(withSettings.text).toContain("https://a.test/account#notifications");
    const ruWithSettings = hostingMail(
      "ru",
      "recovered",
      "Помощник",
      "boom",
      "https://a.test/bot",
      "https://a.test/account#notifications",
    );
    expect(ruWithSettings.text).toContain("Отключить такие письма");
  });
});

describe("bot data copy", () => {
  it("returns Russian and English copy with a fallback", () => {
    const en = botDataCopy("en");
    const ru = botDataCopy("ru");

    expect(ru.title).not.toBe(en.title);
    expect(botDataCopy("de" as never).title).toBe(en.title);
    expect(botDataCopy(null).title).toBe(en.title);

    // Every dynamic string must work for both locales, including singulars.
    for (const copy of [en, ru]) {
      expect(copy.rowCount(1)).toContain("1");
      expect(copy.rowCount(2)).toContain("2");
      expect(copy.exported(1)).toContain("1");
      expect(copy.exported(5)).toContain("5");
      expect(copy.page(1, 10, 30)).toContain("10");
      expect(copy.columnsCount(1)).toContain("1");
      expect(copy.columnsCount(3)).toContain("3");
    }
  });
});

describe("server locale", () => {
  afterEach(() => {
    hoisted.header = undefined;
  });

  it("parses Accept-Language and skips unsupported entries", () => {
    hoisted.header = "xx-UA,de-DE;q=0.8,ru;q=0.5";
    expect(acceptLanguageLocale()).toBe("de");

    hoisted.header = "nonsense";
    expect(acceptLanguageLocale()).toBe("en");

    hoisted.header = undefined;
    expect(acceptLanguageLocale()).toBe("en");
  });

  it("prefers a stored locale and falls back to the header or English", () => {
    hoisted.header = "fr-FR,fr;q=0.9";
    expect(userContentLocale("ru")).toBe("ru");
    expect(userContentLocale("de")).toBe("de");
    expect(userContentLocale("zz")).toBe("fr");
    expect(storedContentLocale("ru")).toBe("ru");
    expect(storedContentLocale(null)).toBe("en");
  });
});

describe("app settings", () => {
  beforeEach(() => {
    resetAppSettingsCache();
    hoisted.db.getAppSetting.mockReset();
    hoisted.db.saveAppSetting.mockReset();
  });

  it("loads once, caches, and saves the normalized settings", () => {
    hoisted.db.getAppSetting.mockReturnValue(JSON.stringify({}));
    const first = getAppSettings();
    const second = getAppSettings();
    expect(first).toBe(second);
    expect(hoisted.db.getAppSetting).toHaveBeenCalledTimes(1);

    const saved = updateAppSettings({});
    expect(saved).toEqual(first);
    expect(hoisted.db.saveAppSetting).toHaveBeenCalledWith(
      "app",
      expect.any(String),
      expect.any(String),
    );

    resetAppSettingsCache();
    getAppSettings();
    expect(hoisted.db.getAppSetting).toHaveBeenCalledTimes(2);
  });

  it("falls back to defaults for missing or broken rows", () => {
    hoisted.db.getAppSetting.mockReturnValue(undefined);
    const defaults = getAppSettings();

    resetAppSettingsCache();
    hoisted.db.getAppSetting.mockReturnValue("{not json");
    const broken = getAppSettings();

    expect(broken).toEqual(defaults);
  });
});

describe("error page", () => {
  it("renders a standalone HTML document", () => {
    const html = renderErrorPage();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("This page didn't load");
  });
});

describe("error capture", () => {
  it("describes errors, cause chains and plain values", () => {
    const inner = Object.assign(new Error("inner"), { statusCode: 503 });
    const outer = new Error("outer", { cause: inner });
    const described = describeError(outer);
    expect(described).toContain("outer");
    expect(described).toContain("caused by: ");
    expect(described).toContain("(status 503)");

    expect(describeError("plain text")).toBe("plain text");
    expect(describeError({ a: 1 })).toBe(JSON.stringify({ a: 1 }));

    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(describeError(circular)).toContain("object Object");
    expect(describeError(() => "fn")).toContain("fn");

    const withoutStack = Object.assign(new Error("no stack"), { stack: undefined });
    expect(describeError(withoutStack)).toContain("no stack");

    const statusErr = Object.assign(new Error("status"), { status: 418 });
    expect(describeError(statusErr)).toContain("(status 418)");

    // The cause chain stops after five levels.
    let chain: unknown = new Error("level-0");
    for (let i = 1; i < 8; i++) chain = new Error(`level-${i}`, { cause: chain });
    expect(describeError(chain)).toContain("level-3");
    expect(describeError(chain)).not.toContain("level-2");
  });

  it("captures one error per async scope and clears it on read", async () => {
    const error = new Error("captured");
    await runWithErrorCapture(async () => {
      console.error(error);
      console.error(new Error("second"));
      expect(consumeCapturedError()).toBe(error);
      expect(consumeCapturedError()).toBeUndefined();
    });

    // Outside a scope, console.error still logs but records nothing.
    console.error(new Error("outside"));
    expect(consumeCapturedError()).toBeUndefined();
  });

  it("records window errors and unhandled rejections", async () => {
    await runWithErrorCapture(async () => {
      const error = new Error("window error");
      window.dispatchEvent(new ErrorEvent("error", { error }));
      const rejection = new Event("unhandledrejection") as Event & { reason?: unknown };
      rejection.reason = new Error("rejection");
      window.dispatchEvent(rejection);
      expect(consumeCapturedError()).toBe(error);
    });

    await runWithErrorCapture(async () => {
      const bareEvent = new Event("error");
      window.dispatchEvent(bareEvent);
      expect(consumeCapturedError()).toBe(bareEvent);
    });
  });
});

describe("start instance", () => {
  it("wraps request middleware and the CSRF filter", async () => {
    await import("@/start");

    expect(hoisted.start.csrfOptions?.filter?.({ handlerType: "serverFn" })).toBe(true);
    expect(hoisted.start.csrfOptions?.filter?.({ handlerType: "router" })).toBe(false);
    expect(hoisted.start.config?.requestMiddleware).toHaveLength(2);

    const handler = hoisted.start.middleware!;
    await expect(handler({ next: async () => ({ ok: true }) })).resolves.toEqual({ ok: true });

    const statusError = Object.assign(new Error("bad request"), { statusCode: 400 });
    await expect(
      handler({
        next: async () => {
          throw statusError;
        },
      }),
    ).rejects.toBe(statusError);

    const response = (await handler({
      next: async () => {
        throw new Error("boom");
      },
    })) as Response;
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("text/html");
  });
});
