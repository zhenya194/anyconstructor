import { describe, expect, it } from "vitest";

import {
  AI_MODELS,
  AI_PROVIDERS,
  AI_PROVIDER_ENV,
  AI_DEFAULT_MODELS,
  DEFAULT_AI_SETTINGS,
  isAiProvider,
  modelsForProvider,
  normalizeAiSettings,
  resolveAiModel,
} from "@/lib/ai-providers";
import { DEFAULT_APP_SETTINGS, normalizeAppSettings } from "@/lib/app-settings";

describe("AI provider catalogue", () => {
  it("lists every provider with an env key and a default model", () => {
    expect(AI_PROVIDERS).toEqual(["claude", "openrouter", "openai"]);
    for (const provider of AI_PROVIDERS) {
      expect(AI_PROVIDER_ENV[provider]).toMatch(/^[A-Z_]+_API_KEY$/);
      expect(AI_DEFAULT_MODELS[provider]).toBeTruthy();
      expect(modelsForProvider(provider).length).toBeGreaterThan(0);
    }
  });

  it("returns no models for an unknown provider", () => {
    expect(modelsForProvider("bogus" as never)).toEqual([]);
  });

  it("recognises only known providers", () => {
    expect(isAiProvider("claude")).toBe(true);
    expect(isAiProvider("openai")).toBe(true);
    expect(isAiProvider("gemini")).toBe(false);
    expect(isAiProvider(null)).toBe(false);
  });

  it("puts free OpenRouter models before paid ones", () => {
    const models = modelsForProvider("openrouter");
    const firstPaid = models.findIndex((model) => !model.free);
    expect(firstPaid).toBeGreaterThan(0);
    expect(models.slice(0, firstPaid).every((model) => model.free)).toBe(true);
    expect(models.slice(firstPaid).every((model) => !model.free)).toBe(true);
    expect(AI_MODELS.openrouter.some((model) => model.id.endsWith(":free"))).toBe(true);
    expect(models.some((model) => !model.free)).toBe(true);
  });

  it("keeps the catalogue free-first ordering for every provider", () => {
    for (const provider of AI_PROVIDERS) {
      const models = modelsForProvider(provider);
      const firstPaid = models.findIndex((model) => !model.free);
      if (firstPaid > 0) {
        expect(models.slice(0, firstPaid).every((model) => model.free)).toBe(true);
      }
      // A copy is returned so the admin panel cannot mutate the catalogue.
      models.pop();
      expect(modelsForProvider(provider)).toHaveLength(AI_MODELS[provider].length);
    }
  });
});

describe("AI settings", () => {
  it("falls back to OpenRouter for unknown input", () => {
    expect(normalizeAiSettings(null)).toEqual(DEFAULT_AI_SETTINGS);
    expect(normalizeAiSettings({ provider: "gemini", model: 42 })).toEqual(DEFAULT_AI_SETTINGS);
    expect(normalizeAiSettings([])).toEqual(DEFAULT_AI_SETTINGS);
  });

  it("keeps a valid provider and trims the model", () => {
    expect(normalizeAiSettings({ provider: "claude", model: "  claude-sonnet-4-5 " })).toEqual({
      provider: "claude",
      model: "claude-sonnet-4-5",
    });
    expect(normalizeAiSettings({ model: "x".repeat(400) }).model).toHaveLength(160);
  });

  it("resolves the model: explicit admin-panel choice, then the provider default", () => {
    expect(resolveAiModel({ provider: "claude", model: "custom" })).toBe("custom");
    expect(resolveAiModel({ provider: "claude", model: "  " })).toBe(AI_DEFAULT_MODELS.claude);
    expect(resolveAiModel({ provider: "openrouter", model: "" })).toBe(
      AI_DEFAULT_MODELS.openrouter,
    );
    expect(resolveAiModel({ provider: "openai", model: "" })).toBe(AI_DEFAULT_MODELS.openai);
  });

  it("is part of the persisted application settings", () => {
    expect(DEFAULT_APP_SETTINGS.ai).toEqual(DEFAULT_AI_SETTINGS);
    expect(normalizeAppSettings({ ai: { provider: "openai", model: "gpt-4.1" } }).ai).toEqual({
      provider: "openai",
      model: "gpt-4.1",
    });
    expect(normalizeAppSettings({}).ai).toEqual(DEFAULT_AI_SETTINGS);
  });
});
