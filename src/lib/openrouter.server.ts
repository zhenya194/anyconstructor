// Server-only AI client for the editor assistant. Reached via dynamic import
// inside server-fn handlers - a top-level import would drag node:fs (and the
// API keys) into the client bundle.
//
// Three providers are supported: Anthropic (Claude), OpenAI and OpenRouter.
// The provider and model come only from the admin panel settings; the API
// keys come only from the environment / .env file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  AI_DEFAULT_MODELS,
  AI_PROVIDER_ENV,
  isAiProvider,
  resolveAiModel,
  type AiProvider,
  type AiSettings,
} from "./ai-providers";
import { appError } from "./errors";
import { createLogger } from "./logger";

const log = createLogger({ component: "ai" });

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/**
 * Reasoning tokens count against the output budget on OpenRouter (the model
 * cannot disable reasoning and defaults to a "high" effort), so the budget is
 * set explicitly: the effort below takes a share of it and the rest stays for
 * the {reply, operations} JSON.
 */
const MAX_OUTPUT_TOKENS = 16384;
/** A hung provider request must not hold a server call open forever. */
export const AI_REQUEST_TIMEOUT_MS = 90_000;
/** The assistant only emits a compact JSON document, so deep thinking is waste. */
const REASONING_EFFORT = "low";

/** OpenRouter's default model slug; kept as a named export for existing callers. */
export const DEFAULT_AI_MODEL = AI_DEFAULT_MODELS.openrouter;

export const AI_OPERATIONS = [
  "add_command",
  "update_command",
  "delete_command",
  "add_block",
  "update_block",
  "delete_block",
  "add_init",
  "update_init",
  "delete_init",
] as const;

const nullable = (schema: z.ZodString) => schema.nullable().default(null);

const opSchema = z.object({
  op: z.enum(AI_OPERATIONS),
  trigger: z.enum(["command", "message", "callback"]).nullable().default(null),
  name: nullable(z.string()),
  description: nullable(z.string()),
  commandId: nullable(z.string()),
  blockId: nullable(z.string()),
  parentBlockId: nullable(z.string()),
  initId: nullable(z.string()),
  blockJson: nullable(z.string()),
  patchJson: nullable(z.string()),
});

const aiResponseSchema = z.object({
  reply: z.string().min(1),
  operations: z.array(opSchema).default([]),
});

export type AiOperation = z.infer<typeof opSchema>;
export type AiModelResponse = z.infer<typeof aiResponseSchema>;

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** Explicit provider/model choice; omitted fields fall back to the defaults. */
export type AiRequestConfig = Partial<AiSettings>;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    operations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: { type: "string", enum: [...AI_OPERATIONS] },
          trigger: { type: ["string", "null"], enum: ["command", "message", "callback", null] },
          name: { type: ["string", "null"] },
          description: { type: ["string", "null"] },
          commandId: { type: ["string", "null"] },
          blockId: { type: ["string", "null"] },
          parentBlockId: { type: ["string", "null"] },
          initId: { type: ["string", "null"] },
          blockJson: { type: ["string", "null"] },
          patchJson: { type: ["string", "null"] },
        },
        required: [
          "op",
          "trigger",
          "name",
          "description",
          "commandId",
          "blockId",
          "parentBlockId",
          "initId",
          "blockJson",
          "patchJson",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["reply", "operations"],
  additionalProperties: false,
} as const;

/** Reads one variable from the .env file; used only when it is absent from the environment. */
function readEnvVarFromFile(name: string): string | null {
  try {
    const raw = readFileSync(path.resolve(process.cwd(), ".env"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || m[1] !== name) continue;
      let value = m[2] ?? "";
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value || null;
    }
  } catch {
    // No readable .env - fall through to "not configured".
  }
  return null;
}

/** Environment variable first, then the .env file on disk. */
function readEnvVar(name: string): string | null {
  const fromEnv = process.env[name];
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  return readEnvVarFromFile(name)?.trim() || null;
}

function apiKeyFor(provider: AiProvider): string | null {
  return readEnvVar(AI_PROVIDER_ENV[provider]);
}

/** Non-2xx answer from a provider; 4xx is permanent (bad slug, auth, quota). */
class AiHttpError extends Error {
  constructor(readonly status: number) {
    super(`AI provider HTTP ${status}`);
  }
}

function splitSystemPrompt(messages: ChatMessage[]): {
  system: string;
  rest: { role: "user" | "assistant"; content: string }[];
} {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const rest = messages
    .filter((m): m is { role: "user" | "assistant"; content: string } => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));
  return { system, rest };
}

/** OpenRouter / OpenAI chat-completions request body. */
function chatCompletionBody(
  provider: "openrouter" | "openai",
  model: string,
  messages: ChatMessage[],
) {
  const body: Record<string, unknown> = {
    model,
    messages,
    response_format: {
      type: "json_schema",
      json_schema: { name: "ai_response", strict: true, schema: RESPONSE_SCHEMA },
    },
  };
  if (provider === "openrouter") {
    // Route only to providers that honour every request field below. Without
    // this the gateway may silently drop the JSON schema and the model answers
    // with prose, which then fails validation.
    body["provider"] = { require_parameters: true };
    body["temperature"] = 0.2;
    body["max_tokens"] = MAX_OUTPUT_TOKENS;
    body["reasoning"] = { effort: REASONING_EFFORT, exclude: true };
  } else {
    // Newer OpenAI models reject a custom temperature, so it is left out.
    body["max_completion_tokens"] = MAX_OUTPUT_TOKENS;
  }
  return body;
}

/** Anthropic Messages request body; the schema is enforced with a forced tool. */
function anthropicBody(model: string, messages: ChatMessage[]) {
  const { system, rest } = splitSystemPrompt(messages);
  return {
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0.2,
    ...(system ? { system } : {}),
    messages: rest,
    tools: [
      {
        name: "ai_response",
        description: "Return the assistant reply and the flow operations.",
        input_schema: RESPONSE_SCHEMA,
      },
    ],
    tool_choice: { type: "tool", name: "ai_response" },
  };
}

/**
 * One raw completion call. Throws a coded appError for missing config and
 * transport/parse failures, AiHttpError for non-2xx answers.
 */
async function callProvider(messages: ChatMessage[], config?: AiRequestConfig): Promise<string> {
  const provider: AiProvider = isAiProvider(config?.provider) ? config.provider : "openrouter";
  const apiKey = apiKeyFor(provider);
  if (!apiKey) throw appError("aiNotConfigured");
  const model = resolveAiModel({
    provider,
    model: typeof config?.model === "string" ? config.model : "",
  });

  let url: string;
  let headers: Record<string, string>;
  let body: unknown;
  if (provider === "claude") {
    url = ANTHROPIC_URL;
    headers = {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    };
    body = anthropicBody(model, messages);
  } else if (provider === "openai") {
    url = OPENAI_URL;
    headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
    body = chatCompletionBody("openai", model, messages);
  } else {
    url = OPENROUTER_URL;
    headers = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "AnyConstructor",
    };
    body = chatCompletionBody("openrouter", model, messages);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    log.error("AI request failed", { err, provider });
    throw appError("aiUnavailable");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    log.error("AI provider responded with an error", {
      status: res.status,
      provider,
      model,
      detail: detail.slice(0, 500),
    });
    throw new AiHttpError(res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw appError("aiStructuredOutput");
  }
  const content = provider === "claude" ? anthropicContent(data) : completionContent(data);
  if (!content) throw appError("aiStructuredOutput");
  return content;
}

/** Reads the forced tool input from an Anthropic answer, as a JSON string. */
function anthropicContent(data: unknown): string | null {
  const blocks = (data as { content?: unknown } | null)?.content;
  if (!Array.isArray(blocks)) return null;
  for (const block of blocks) {
    const b = block as { type?: unknown; input?: unknown; text?: unknown } | null;
    if (b?.type === "tool_use" && b.input && typeof b.input === "object") {
      return JSON.stringify(b.input);
    }
  }
  return messageText(blocks);
}

/** Reads the assistant text from a chat-completions answer. */
function completionContent(data: unknown): string | null {
  return messageText(
    (data as { choices?: { message?: { content?: unknown } }[] | null } | null)?.choices?.[0]
      ?.message?.content,
  );
}

/** Models sometimes wrap JSON in a ```json fence despite the schema; unwrap it. */
function unwrapJsonFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1]?.trim() ?? trimmed;
}

/**
 * Reads the assistant text from a completion message. Providers answer with a
 * plain string, but some multimodal/OpenRouter adapters send content parts.
 */
function messageText(content: unknown): string | null {
  if (typeof content === "string") return content.trim() ? content : null;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) => {
      if (typeof part === "string") return part;
      const value = (part as { text?: unknown } | null)?.text;
      return typeof value === "string" ? value : "";
    })
    .join("");
  return text.trim() ? text : null;
}

/** Parses and validates the model output; throws aiStructuredOutput on any mismatch. */
function parseModelResponse(content: string): AiModelResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(unwrapJsonFence(content));
  } catch {
    throw appError("aiStructuredOutput");
  }
  const result = aiResponseSchema.safeParse(raw);
  if (!result.success) {
    log.error("AI structured output failed validation", {
      issues: result.error.issues.slice(0, 5),
    });
    throw appError("aiStructuredOutput");
  }
  return result.data;
}

/**
 * Asks the model for the structured answer. One retry for transient failures
 * (network, 5xx, unparseable output): the first attempt is the honest request;
 * on failure the same conversation is sent once more. Permanent failures are
 * not retried - a 4xx answer (unknown/unpaid model slug, bad key, exhausted
 * quota, rate limit) cannot succeed on an immediate repeat.
 */
export async function generateAiResponse(
  messages: ChatMessage[],
  config?: AiRequestConfig,
): Promise<AiModelResponse> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return parseModelResponse(await callProvider(messages, config));
    } catch (err) {
      // A missing key or a 4xx answer will never succeed on retry.
      if (err instanceof Error && err.message === "appError:aiNotConfigured") throw err;
      if (err instanceof AiHttpError && err.status < 500) {
        log.error("AI request failed without retry", { err, status: err.status });
        throw appError("aiUnavailable");
      }
      lastError = err;
    }
  }
  log.error("AI failed after retry", { err: lastError });
  // Surface structured-output failures distinctly from transport failures when we know.
  if (lastError instanceof AiHttpError) throw appError("aiUnavailable");
  const known =
    lastError instanceof Error && lastError.message.startsWith("appError:")
      ? lastError
      : appError("aiStructuredOutput");
  throw known;
}
