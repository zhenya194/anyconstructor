// Server-only OpenRouter client for the AI assistant. Reached via dynamic
// import inside server-fn handlers - a top-level import would drag node:fs
// (and the API key) into the client bundle.
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { appError } from "./errors";
import { createLogger } from "./logger";

const log = createLogger({ component: "ai" });

/**
 * Paid "Inkling 2 Small" reasoning model from Thinking Machines Lab. It has no
 * ":free" variant, so the slug below is the paid endpoint. It supports strict
 * structured outputs, which the assistant relies on. The model stays
 * configurable via OPENROUTER_MODEL; this constant is only the fallback.
 */
export const DEFAULT_AI_MODEL = "thinkingmachines/inkling-2-small";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/**
 * Reasoning tokens count against the output budget on OpenRouter (the model
 * cannot disable reasoning and defaults to a "high" effort), so the budget is
 * set explicitly: the effort below takes a share of it and the rest stays for
 * the {reply, operations} JSON.
 */
const MAX_OUTPUT_TOKENS = 16384;
/** The assistant only emits a compact JSON document, so deep thinking is waste. */
const REASONING_EFFORT = "low";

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

function openRouterKey(): string | null {
  const fromEnv = process.env["OPENROUTER_API_KEY"];
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  return readEnvVarFromFile("OPENROUTER_API_KEY");
}

/** Model slug from OPENROUTER_MODEL, falling back to the bundled default. */
function aiModel(): string {
  const fromEnv = process.env["OPENROUTER_MODEL"];
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  return readEnvVarFromFile("OPENROUTER_MODEL")?.trim() || DEFAULT_AI_MODEL;
}

/** Non-2xx answer from OpenRouter; 4xx is permanent (bad slug, auth, quota). */
class OpenRouterHttpError extends Error {
  constructor(readonly status: number) {
    super(`OpenRouter HTTP ${status}`);
  }
}

/**
 * One raw completion call. Throws a coded appError for missing config and
 * transport/parse failures, OpenRouterHttpError for non-2xx answers.
 */
async function callOpenRouter(messages: ChatMessage[]): Promise<string> {
  const apiKey = openRouterKey();
  if (!apiKey) throw appError("aiNotConfigured");
  const model = aiModel();
  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "AnyConstructor",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: MAX_OUTPUT_TOKENS,
        reasoning: { effort: REASONING_EFFORT, exclude: true },
        // Route only to providers that honour every request field below.
        // Without this the gateway may silently drop the JSON schema and the
        // model answers with prose, which then fails validation.
        provider: { require_parameters: true },
        response_format: {
          type: "json_schema",
          json_schema: { name: "ai_response", strict: true, schema: RESPONSE_SCHEMA },
        },
      }),
    });
  } catch (err) {
    log.error("OpenRouter request failed", { err });
    throw appError("aiUnavailable");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    log.error("OpenRouter responded with an error", {
      status: res.status,
      model,
      detail: detail.slice(0, 500),
    });
    throw new OpenRouterHttpError(res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw appError("aiStructuredOutput");
  }
  const content = messageText(
    (data as { choices?: { message?: { content?: unknown } }[] | null } | null)?.choices?.[0]
      ?.message?.content,
  );
  if (!content) throw appError("aiStructuredOutput");
  return content;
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
export async function generateAiResponse(messages: ChatMessage[]): Promise<AiModelResponse> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return parseModelResponse(await callOpenRouter(messages));
    } catch (err) {
      // A missing key or a 4xx answer will never succeed on retry.
      if (err instanceof Error && err.message === "appError:aiNotConfigured") throw err;
      if (err instanceof OpenRouterHttpError && err.status < 500) {
        log.error("AI request failed without retry", { err, status: err.status });
        throw appError("aiUnavailable");
      }
      lastError = err;
    }
  }
  log.error("AI failed after retry", { err: lastError });
  // Surface structured-output failures distinctly from transport failures when we know.
  if (lastError instanceof OpenRouterHttpError) throw appError("aiUnavailable");
  const known =
    lastError instanceof Error && lastError.message.startsWith("appError:")
      ? lastError
      : appError("aiStructuredOutput");
  throw known;
}
