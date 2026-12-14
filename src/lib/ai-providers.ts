/**
 * AI provider catalogue shared by the admin panel and the server client.
 *
 * Pure module: no Node APIs, no secrets. API keys are read from the
 * environment by `openrouter.server.ts`; this file only lists the supported
 * providers, their default models and the model choices shown in the admin
 * panel. OpenRouter models are listed free first, then paid.
 */

export type AiProvider = "claude" | "openrouter" | "openai";

export type AiModelOption = {
  /** Provider model slug sent in the API request. */
  id: string;
  /** Human label for the admin panel. */
  label: string;
  /** True for OpenRouter models with a ":free" endpoint. */
  free: boolean;
};

export type AiSettings = {
  provider: AiProvider;
  /** Empty string = the provider's default model. */
  model: string;
};

export const AI_PROVIDERS: readonly AiProvider[] = ["claude", "openrouter", "openai"];

export const AI_PROVIDER_ENV: Record<AiProvider, string> = {
  claude: "ANTHROPIC_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  openai: "OPENAI_API_KEY",
};

/**
 * Fallback model per provider. OpenRouter keeps the slug the project used
 * before providers were selectable; OPENROUTER_MODEL still overrides it.
 */
export const AI_DEFAULT_MODELS: Record<AiProvider, string> = {
  claude: "claude-sonnet-4-5",
  openrouter: "thinkingmachines/inkling-2-small",
  openai: "gpt-4.1",
};

const FREE = (id: string, label: string): AiModelOption => ({ id, label, free: true });
const PAID = (id: string, label: string): AiModelOption => ({ id, label, free: false });

/** Curated choices; admins can still type any other slug in the model field. */
export const AI_MODELS: Record<AiProvider, readonly AiModelOption[]> = {
  claude: [
    PAID("claude-sonnet-4-5", "Claude Sonnet 4.5"),
    PAID("claude-opus-4-1", "Claude Opus 4.1"),
    PAID("claude-haiku-4-5", "Claude Haiku 4.5"),
    PAID("claude-3-7-sonnet-latest", "Claude 3.7 Sonnet"),
    PAID("claude-3-5-haiku-latest", "Claude 3.5 Haiku"),
  ],
  openrouter: [
    FREE("deepseek/deepseek-r1-0528:free", "DeepSeek R1 0528"),
    FREE("deepseek/deepseek-chat-v3-0324:free", "DeepSeek V3 0324"),
    FREE("meta-llama/llama-3.3-70b-instruct:free", "Llama 3.3 70B Instruct"),
    FREE("google/gemini-2.0-flash-exp:free", "Gemini 2.0 Flash"),
    FREE("qwen/qwen3-235b-a22b:free", "Qwen3 235B A22B"),
    FREE("mistralai/mistral-small-3.2-24b-instruct:free", "Mistral Small 3.2 24B"),
    FREE("moonshotai/kimi-k2:free", "Kimi K2"),
    FREE("z-ai/glm-4.5-air:free", "GLM 4.5 Air"),
    PAID(AI_DEFAULT_MODELS.openrouter, "Inkling 2 Small"),
    PAID("anthropic/claude-sonnet-4.5", "Claude Sonnet 4.5"),
    PAID("openai/gpt-4.1", "GPT-4.1"),
    PAID("openai/gpt-5", "GPT-5"),
    PAID("google/gemini-2.5-pro", "Gemini 2.5 Pro"),
    PAID("deepseek/deepseek-chat", "DeepSeek Chat"),
    PAID("moonshotai/kimi-k2", "Kimi K2 (paid)"),
  ],
  openai: [
    PAID("gpt-4.1", "GPT-4.1"),
    PAID("gpt-4.1-mini", "GPT-4.1 mini"),
    PAID("gpt-4o", "GPT-4o"),
    PAID("gpt-4o-mini", "GPT-4o mini"),
    PAID("o4-mini", "o4-mini"),
  ],
};

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === "string" && (AI_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Model choices for one provider, free OpenRouter models first. The order of
 * AI_MODELS is kept inside each price group.
 */
export function modelsForProvider(provider: AiProvider): AiModelOption[] {
  const models = AI_MODELS[provider] ?? [];
  if (provider !== "openrouter") return [...models];
  return [...models.filter((model) => model.free), ...models.filter((model) => !model.free)];
}

export const DEFAULT_AI_SETTINGS: AiSettings = { provider: "openrouter", model: "" };

/**
 * Merges stored/API input over the defaults. Unknown providers fall back to
 * OpenRouter and the model is clamped to a safe slug length.
 */
export function normalizeAiSettings(value: unknown): AiSettings {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const provider = isAiProvider(raw["provider"]) ? raw["provider"] : DEFAULT_AI_SETTINGS.provider;
  const model = typeof raw["model"] === "string" ? raw["model"].trim().slice(0, 160) : "";
  return { provider, model };
}

/** Model sent to the API: explicit choice first, then the provider default. */
export function resolveAiModel(settings: AiSettings, envModel?: string | null): string {
  const explicit = settings.model.trim();
  if (explicit) return explicit;
  if (settings.provider === "openrouter") {
    const fromEnv = envModel?.trim();
    if (fromEnv) return fromEnv;
  }
  return AI_DEFAULT_MODELS[settings.provider];
}
