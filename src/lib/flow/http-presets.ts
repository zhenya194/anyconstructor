/**
 * Ready-made integration presets for `http_request` blocks.
 *
 * A preset only fills friendly fields (an ID, a page, a prompt above); the
 * request itself is assembled here into the same method/url/body/headers a
 * manual block would carry, so the simulator, the server proxy and the
 * generated Python all keep using the one existing mechanism. Secrets enter
 * only as `{secret:NAME}` references — never raw values.
 */
import type { HttpHeader, HttpPresetKind, HttpRequestBlock } from "./types";

export type ResolvedHttpRequest = {
  method: "GET" | "POST";
  url: string;
  body: string;
  headers: HttpHeader[];
};

export type HttpPresetFieldDef = {
  /** Key in `presetFields`. */
  key: string;
  kind: "text" | "textarea" | "secret" | "select";
  /** Default when the field is absent/empty (selects only). */
  defaultValue?: string;
  options?: string[];
};

/** Fields of every preset, in editor order. Secret fields hold a stored-secret name. */
export const HTTP_PRESET_FIELDS: Record<HttpPresetKind, HttpPresetFieldDef[]> = {
  google_sheets: [
    { key: "spreadsheetId", kind: "text" },
    { key: "sheet", kind: "text" },
    { key: "values", kind: "textarea" },
    { key: "apiKey", kind: "secret" },
  ],
  notion: [
    { key: "pageId", kind: "text" },
    { key: "title", kind: "text" },
    { key: "content", kind: "textarea" },
    { key: "token", kind: "secret" },
  ],
  openai: [
    {
      key: "model",
      kind: "select",
      defaultValue: "gpt-4o-mini",
      options: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    },
    { key: "prompt", kind: "textarea" },
    { key: "apiKey", kind: "secret" },
  ],
  claude: [
    {
      key: "model",
      kind: "select",
      defaultValue: "claude-sonnet-4-5",
      options: ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"],
    },
    { key: "prompt", kind: "textarea" },
    { key: "apiKey", kind: "secret" },
  ],
};

export const HTTP_PRESET_KINDS = Object.keys(HTTP_PRESET_FIELDS) as HttpPresetKind[];

/** Default stored-secret names suggested by the preset auth fields. */
export const HTTP_PRESET_SECRET_DEFAULTS: Record<HttpPresetKind, string> = {
  google_sheets: "GOOGLE_API_KEY",
  notion: "NOTION_TOKEN",
  openai: "OPENAI_API_KEY",
  claude: "ANTHROPIC_API_KEY",
};

const DEFAULT_SECRET_FIELD = "apiKey";

/** The preset's auth field key (where the stored-secret NAME goes); null for unknown kinds. */
export function presetSecretField(preset: unknown): string | null {
  if (typeof preset !== "string") return null;
  const defs = HTTP_PRESET_FIELDS[preset as HttpPresetKind];
  const secret = defs?.find((d) => d.kind === "secret");
  return secret?.key ?? DEFAULT_SECRET_FIELD;
}

/** `{secret:NAME}` for a preset field value, or "" when it is not a valid secret name. */
export function presetSecretRef(value: string | undefined): string {
  const name = (value ?? "").trim().toUpperCase();
  return /^[A-Z_][A-Z0-9_]*$/.test(name) ? `{secret:${name}}` : "";
}

/** Cell values of a Sheets `values` field: one value per line, `{var}` refs kept literal. */
export function parseSheetValues(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

/** Builds the preset request. Returns an empty URL when required fields are missing. */
export function buildPresetRequest(
  preset: HttpPresetKind,
  fields: Record<string, string>,
): ResolvedHttpRequest {
  const f = (key: string) => fields[key] ?? "";
  const headers: HttpHeader[] = [{ name: "Content-Type", value: "application/json" }];
  switch (preset) {
    case "google_sheets": {
      const id = f("spreadsheetId").trim();
      const sheet = f("sheet").trim() || "Sheet1";
      const key = presetSecretRef(f("apiKey"));
      const values = parseSheetValues(f("values"));
      const url =
        id.length > 0
          ? `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(sheet)}:append?valueInputOption=RAW${key ? `&key=${key}` : ""}`
          : "";
      const body = JSON.stringify({ values: [values] });
      if (key) headers.push({ name: "Authorization", value: `Bearer ${key}` });
      return { method: "POST", url, body, headers };
    }
    case "notion": {
      const pageId = f("pageId").trim();
      const token = presetSecretRef(f("token"));
      const title = f("title").trim();
      const content = f("content").trim();
      const url = "https://api.notion.com/v1/pages";
      headers.push({ name: "Notion-Version", value: "2022-06-28" });
      if (token) headers.push({ name: "Authorization", value: `Bearer ${token}` });
      const children = content
        ? [
            {
              object: "block",
              type: "paragraph",
              paragraph: { rich_text: [{ type: "text", text: { content } }] },
            },
          ]
        : [];
      const body = JSON.stringify({
        parent: { page_id: pageId },
        properties: title ? { title: [{ type: "text", text: { content: title } }] } : undefined,
        children,
      });
      return { method: "POST", url, body, headers };
    }
    case "openai": {
      const modelDefs = HTTP_PRESET_FIELDS.openai.find((d) => d.key === "model");
      const model = f("model").trim() || modelDefs?.defaultValue || "gpt-4o-mini";
      const prompt = f("prompt").trim();
      const key = presetSecretRef(f("apiKey"));
      if (key) headers.push({ name: "Authorization", value: `Bearer ${key}` });
      const messages = prompt ? [{ role: "user", content: prompt }] : [];
      const body = JSON.stringify({ model, messages });
      return { method: "POST", url: "https://api.openai.com/v1/chat/completions", body, headers };
    }
    case "claude": {
      const modelDefs = HTTP_PRESET_FIELDS.claude.find((d) => d.key === "model");
      const model = f("model").trim() || modelDefs?.defaultValue || "claude-sonnet-4-5";
      const prompt = f("prompt").trim();
      const key = presetSecretRef(f("apiKey"));
      headers.push({ name: "anthropic-version", value: "2023-06-01" });
      if (key) headers.push({ name: "x-api-key", value: key });
      const body = JSON.stringify({
        model,
        max_tokens: 1024,
        messages: [{ role: "user", content: prompt }],
      });
      return { method: "POST", url: "https://api.anthropic.com/v1/messages", body, headers };
    }
  }
}

/**
 * The request a block actually performs: the built preset request when a preset
 * is set, otherwise its manual fields. Manual headers drop empty pairs.
 */
export function resolveHttpRequest(b: HttpRequestBlock): ResolvedHttpRequest {
  if (b.preset && HTTP_PRESET_FIELDS[b.preset]) {
    return buildPresetRequest(b.preset, b.presetFields ?? {});
  }
  const headers = (b.headers ?? []).filter((h) => h.name.trim().length > 0);
  return { method: b.method, url: b.url, body: b.method === "POST" ? b.body : "", headers };
}

/**
 * Every text carrying `{secret:NAME}` / `{variable}` refs for scanners (codegen
 * fmt/secrets detection): the resolved url/body/headers, plus the raw manual
 * fields of a preset block (in case the user flipped back and forth).
 */
export function httpRequestTexts(b: HttpRequestBlock): string[] {
  const resolved = resolveHttpRequest(b);
  return [
    resolved.url,
    resolved.body,
    ...resolved.headers.map((h) => h.value),
    ...(b.preset ? [b.url, b.body, ...(b.headers ?? []).map((h) => h.value)] : []),
  ];
}
