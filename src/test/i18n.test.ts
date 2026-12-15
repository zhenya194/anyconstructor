import { createElement } from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  LOCALES,
  LocaleProvider,
  getSystemLocale,
  resolveInitialLocale,
  useTranslation,
  type Locale,
} from "../lib/i18n";

describe("i18n localization system", () => {
  it("defines all required locales", () => {
    const codes = LOCALES.map((l) => l.code);
    expect(codes).toEqual([
      "ru",
      "en",
      "de",
      "es",
      "uk",
      "be",
      "fr",
      "it",
      "zh",
      "ja",
      "ko",
      "pt",
      "hi",
      "tr",
      "pl",
    ]);
  });

  it("falls back to 'en' when system language cannot be determined or is unsupported", () => {
    const originalNavigator = globalThis.navigator;

    // @ts-expect-error mocking navigator
    delete globalThis.navigator;
    expect(getSystemLocale()).toBe("en");

    // Unsupported languages
    Object.defineProperty(globalThis, "navigator", {
      value: { language: "nl-NL" },
      configurable: true,
    });
    expect(getSystemLocale()).toBe("en");

    Object.defineProperty(globalThis, "navigator", {
      value: { language: "sv-SE" },
      configurable: true,
    });
    expect(getSystemLocale()).toBe("en");

    // Restore
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
  });

  it("detects system language correctly for all supported locales", () => {
    const testCases: [string, Locale][] = [
      ["ru", "ru"],
      ["ru-RU", "ru"],
      ["en", "en"],
      ["en-US", "en"],
      ["en-GB", "en"],
      ["de", "de"],
      ["de-DE", "de"],
      ["es", "es"],
      ["es-ES", "es"],
      ["uk", "uk"],
      ["uk-UA", "uk"],
      ["it", "it"],
      ["it-IT", "it"],
      ["fr", "fr"],
      ["fr-FR", "fr"],
      ["be", "be"],
      ["be-BY", "be"],
      ["zh", "zh"],
      ["zh-CN", "zh"],
      ["zh-TW", "zh"],
      ["ja", "ja"],
      ["ja-JP", "ja"],
      ["ko", "ko"],
      ["ko-KR", "ko"],
      ["pt", "pt"],
      ["pt-BR", "pt"],
      ["pt-PT", "pt"],
      ["hi", "hi"],
      ["hi-IN", "hi"],
      ["tr", "tr"],
      ["tr-TR", "tr"],
      ["pl", "pl"],
      ["pl-PL", "pl"],
    ];

    for (const [lang, expected] of testCases) {
      Object.defineProperty(globalThis, "navigator", {
        value: { language: lang },
        configurable: true,
      });
      expect(getSystemLocale()).toBe(expected);
    }
  });

  it("resolveInitialLocale uses stored locale if valid, else falls back", () => {
    expect(resolveInitialLocale("de")).toBe("de");
    expect(resolveInitialLocale("es")).toBe("es");
    expect(resolveInitialLocale("uk")).toBe("uk");
    expect(resolveInitialLocale("ru")).toBe("ru");
    expect(resolveInitialLocale("en")).toBe("en");
    expect(resolveInitialLocale("it")).toBe("it");
    expect(resolveInitialLocale("fr")).toBe("fr");
    expect(resolveInitialLocale("be")).toBe("be");
    expect(resolveInitialLocale("zh")).toBe("zh");
    expect(resolveInitialLocale("ja")).toBe("ja");
    expect(resolveInitialLocale("ko")).toBe("ko");
    expect(resolveInitialLocale("pt")).toBe("pt");
    expect(resolveInitialLocale("hi")).toBe("hi");
    expect(resolveInitialLocale("tr")).toBe("tr");
    expect(resolveInitialLocale("pl")).toBe("pl");

    // Invalid stored locale falls back to system locale (or 'en')
    Object.defineProperty(globalThis, "navigator", {
      value: { language: "es-ES" },
      configurable: true,
    });
    expect(resolveInitialLocale("invalid")).toBe("es");
    expect(resolveInitialLocale(null)).toBe("es");
  });

  it("restores a supported locale saved in localStorage", () => {
    localStorage.setItem("locale", "de");
    const Probe = () => createElement("span", null, useTranslation().locale);
    const { getByText } = render(createElement(LocaleProvider, null, createElement(Probe)));
    expect(getByText("de")).toBeTruthy();
    localStorage.removeItem("locale");
  });

  it("keeps setLocale stable across locale changes so effects do not re-run", () => {
    const seen: Array<(locale: Locale) => void> = [];
    const Probe = () => {
      const { locale, setLocale } = useTranslation();
      seen.push(setLocale);
      return createElement(
        "button",
        { onClick: () => setLocale(locale === "en" ? "de" : "en") },
        locale,
      );
    };
    const { getByRole, getByText } = render(
      createElement(LocaleProvider, { initialLocale: "en", children: createElement(Probe) }),
    );
    expect(getByText("en")).toBeTruthy();
    const first = seen[0];

    fireEvent.click(getByRole("button"));

    expect(getByText("de")).toBeTruthy();
    expect(seen.every((fn) => fn === first)).toBe(true);
  });

  it("throws when the translation hook is used outside the provider", () => {
    const Probe = () => {
      useTranslation();
      return null;
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(createElement(Probe))).toThrow(/LocaleProvider/);
    errors.mockRestore();
  });

  it("works without localStorage and ignores an unsupported stored locale", () => {
    const originalNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      value: { language: "fr-FR" },
      configurable: true,
    });
    localStorage.setItem("locale", "xx");
    const Probe = () => {
      const { locale, setLocale } = useTranslation();
      return createElement("button", { onClick: () => setLocale("de") }, locale);
    };
    vi.stubGlobal("localStorage", undefined);
    const withoutStorage = render(createElement(LocaleProvider, null, createElement(Probe)));
    expect(withoutStorage.getByText("fr")).toBeTruthy();
    fireEvent.click(withoutStorage.getByRole("button"));
    expect(withoutStorage.getByText("de")).toBeTruthy();
    withoutStorage.unmount();
    vi.unstubAllGlobals();

    localStorage.setItem("locale", "xx");
    const unsupported = render(createElement(LocaleProvider, null, createElement(Probe)));
    expect(unsupported.getByText("fr")).toBeTruthy();
    unsupported.unmount();
    localStorage.removeItem("locale");
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
  });

  it("survives storage failures and missing navigator language", () => {
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    Object.defineProperty(globalThis, "navigator", {
      value: { language: undefined },
      configurable: true,
    });
    expect(getSystemLocale()).toBe("en");
    const Probe = () => {
      const { locale, setLocale } = useTranslation();
      return createElement("button", { onClick: () => setLocale("de") }, locale);
    };
    const { getByRole, getByText } = render(
      createElement(LocaleProvider, null, createElement(Probe)),
    );
    expect(getByText("en")).toBeTruthy();
    fireEvent.click(getByRole("button"));
    expect(getByText("de")).toBeTruthy();
    getSpy.mockRestore();
    setSpy.mockRestore();

    vi.stubGlobal("localStorage", undefined);
    const local = render(
      createElement(LocaleProvider, { initialLocale: "en", children: createElement(Probe) }),
    );
    expect(local.getByText("en")).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
