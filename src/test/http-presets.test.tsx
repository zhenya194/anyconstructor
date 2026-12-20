import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HttpRequestEditor } from "@/components/editor/blocks/actions";
import { generateBotFiles } from "@/lib/codegen";
import {
  buildPresetRequest,
  flowSecretRefs,
  HTTP_PRESET_FIELDS,
  HTTP_PRESET_KINDS,
  HTTP_PRESET_SECRET_DEFAULTS,
  parseFlow,
  parseSheetValues,
  presetSecretField,
  presetSecretRef,
  resolveHttpRequest,
  type Block,
  type CommandBlock,
  type Flow,
  type HttpRequestBlock,
} from "@/lib/flow";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { ru } from "@/lib/i18n/locales/ru";
import { FlowSimulator } from "@/lib/simulator/engine";

const httpBlock = (patch: Partial<HttpRequestBlock> = {}): HttpRequestBlock => ({
  id: "h1",
  type: "http_request",
  method: "GET",
  url: "https://api.example.com",
  body: "",
  variable: "r",
  ...patch,
});

const cmd = (name: string, blocks: Block[]): CommandBlock => ({
  id: `c_${name}`,
  trigger: "command",
  name,
  description: "",
  blocks,
});

const flowWith = (blocks: Block[]): Flow => ({
  commands: [cmd("start", blocks)],
  init: [],
  layout: {},
  initPos: { c: 0, r: 0 },
});

describe("buildPresetRequest", () => {
  it("builds a Google Sheets append request with the secret in the URL and an auth header", () => {
    const r = buildPresetRequest("google_sheets", {
      spreadsheetId: "abc 123",
      sheet: "Data Sheet",
      values: "one\n\n two \r\n{user}",
      apiKey: "google_key",
    });
    expect(r.method).toBe("POST");
    expect(r.url).toBe(
      "https://sheets.googleapis.com/v4/spreadsheets/abc%20123/values/Data%20Sheet:append?valueInputOption=RAW&key={secret:GOOGLE_KEY}",
    );
    expect(JSON.parse(r.body)).toEqual({ values: [["one", "two", "{user}"]] });
    expect(r.headers).toContainEqual({
      name: "Authorization",
      value: "Bearer {secret:GOOGLE_KEY}",
    });
  });

  it("returns an empty Sheets URL without a spreadsheet id and defaults the sheet name", () => {
    const r = buildPresetRequest("google_sheets", { spreadsheetId: " ", values: "x" });
    expect(r.url).toBe("");
    const withId = buildPresetRequest("google_sheets", { spreadsheetId: "id1", values: "" });
    expect(withId.url).toContain("/values/Sheet1:append");
    expect(JSON.parse(withId.body)).toEqual({ values: [[]] });
  });

  it("builds a Notion page request with version and auth headers", () => {
    const r = buildPresetRequest("notion", {
      pageId: "page-1",
      title: "Hello",
      content: "Body text",
      token: "NOTION_TOKEN",
    });
    expect(r.method).toBe("POST");
    expect(r.url).toBe("https://api.notion.com/v1/pages");
    expect(r.headers).toContainEqual({ name: "Notion-Version", value: "2022-06-28" });
    expect(r.headers).toContainEqual({
      name: "Authorization",
      value: "Bearer {secret:NOTION_TOKEN}",
    });
    const body = JSON.parse(r.body) as {
      parent: { page_id: string };
      properties: { title: { text: { content: string } }[] };
      children: { paragraph: { rich_text: { text: { content: string } }[] } }[];
    };
    expect(body.parent.page_id).toBe("page-1");
    expect(body.properties.title[0]!.text.content).toBe("Hello");
    expect(body.children[0]!.paragraph.rich_text[0]!.text.content).toBe("Body text");
  });

  it("omits empty Notion properties and children", () => {
    const r = buildPresetRequest("notion", { pageId: "p", title: "", content: "", token: "" });
    const body = JSON.parse(r.body) as Record<string, unknown>;
    expect(body["properties"]).toBeUndefined();
    expect(body["children"]).toEqual([]);
    expect(r.headers.some((h) => h.name === "Authorization")).toBe(false);
  });

  it("builds an OpenAI chat request with the default model", () => {
    const r = buildPresetRequest("openai", { prompt: "Say hi", apiKey: "OPENAI_API_KEY" });
    expect(r.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(JSON.parse(r.body)).toEqual({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "Say hi" }],
    });
    expect(r.headers).toContainEqual({
      name: "Authorization",
      value: "Bearer {secret:OPENAI_API_KEY}",
    });
  });

  it("keeps a chosen OpenAI model and sends no messages for an empty prompt", () => {
    const r = buildPresetRequest("openai", { model: "gpt-4o", prompt: " " });
    expect(JSON.parse(r.body)).toEqual({ model: "gpt-4o", messages: [] });
  });

  it("builds a Claude messages request with version and key headers", () => {
    const r = buildPresetRequest("claude", {
      model: "claude-opus-4-5",
      prompt: "Hi",
      apiKey: "ANTHROPIC_API_KEY",
    });
    expect(r.url).toBe("https://api.anthropic.com/v1/messages");
    expect(r.headers).toContainEqual({ name: "anthropic-version", value: "2023-06-01" });
    expect(r.headers).toContainEqual({ name: "x-api-key", value: "{secret:ANTHROPIC_API_KEY}" });
    expect(JSON.parse(r.body)).toEqual({
      model: "claude-opus-4-5",
      max_tokens: 1024,
      messages: [{ role: "user", content: "Hi" }],
    });
  });

  it("uses the default Claude model when none is chosen", () => {
    const r = buildPresetRequest("claude", { prompt: "Hi" });
    expect(JSON.parse(r.body).model).toBe("claude-sonnet-4-5");
  });
});

describe("preset helpers", () => {
  it("validates secret names and uppercases them", () => {
    expect(presetSecretRef(" openai_key ")).toBe("{secret:OPENAI_KEY}");
    expect(presetSecretRef("_ok1")).toBe("{secret:_OK1}");
    expect(presetSecretRef("1bad")).toBe("");
    expect(presetSecretRef("has-dash")).toBe("");
    expect(presetSecretRef("")).toBe("");
    expect(presetSecretRef(undefined)).toBe("");
  });

  it("parses sheet values one per line without dropping variable refs", () => {
    expect(parseSheetValues("a\r\n\n {name} \n")).toEqual(["a", "{name}"]);
    expect(parseSheetValues("")).toEqual([]);
  });

  it("finds the secret field of every preset and defaults safely", () => {
    expect(presetSecretField("google_sheets")).toBe("apiKey");
    expect(presetSecretField("notion")).toBe("token");
    expect(presetSecretField("openai")).toBe("apiKey");
    expect(presetSecretField("claude")).toBe("apiKey");
    expect(presetSecretField("unknown")).toBe("apiKey");
    expect(presetSecretField(undefined)).toBeNull();
    expect(presetSecretField(42)).toBeNull();
  });

  it("declares fields and secret defaults for all four presets", () => {
    expect(HTTP_PRESET_KINDS).toEqual(["google_sheets", "notion", "openai", "claude"]);
    for (const kind of HTTP_PRESET_KINDS) {
      expect(HTTP_PRESET_FIELDS[kind].some((f) => f.kind === "secret")).toBe(true);
      expect(HTTP_PRESET_SECRET_DEFAULTS[kind]).toMatch(/^[A-Z_]+$/);
    }
  });
});

describe("resolveHttpRequest", () => {
  it("keeps manual blocks in their historical shape", () => {
    expect(resolveHttpRequest(httpBlock())).toEqual({
      method: "GET",
      url: "https://api.example.com",
      body: "",
      headers: [],
    });
    const post = resolveHttpRequest(
      httpBlock({
        method: "POST",
        body: "{}",
        headers: [
          { name: " X-Key ", value: "v" },
          { name: " ", value: "drop" },
        ],
      }),
    );
    expect(post.body).toBe("{}");
    expect(post.headers).toEqual([{ name: " X-Key ", value: "v" }]);
  });

  it("drops the manual body on GET", () => {
    expect(resolveHttpRequest(httpBlock({ method: "GET", body: "ignored" })).body).toBe("");
  });

  it("prefers the built preset request over manual fields", () => {
    const r = resolveHttpRequest(
      httpBlock({
        preset: "openai",
        presetFields: { prompt: "Hi", apiKey: "OPENAI_API_KEY" },
        url: "https://manual.example",
      }),
    );
    expect(r.url).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("builds a preset request when presetFields is missing", () => {
    const preset = {
      id: "h",
      type: "http_request",
      method: "GET",
      url: "",
      body: "",
      variable: "",
      preset: "notion",
    } as never;
    const resolved = resolveHttpRequest(preset);
    expect(resolved.method).toBe("POST");
  });

  it("falls back to manual fields for an unknown preset kind", () => {
    const r = resolveHttpRequest(httpBlock({ preset: "nope" as never }));
    expect(r.url).toBe("https://api.example.com");
  });
});

describe("parseFlow: http_request preset and headers", () => {
  const parseBlocks = (blocks: unknown[]) =>
    parseFlow({
      commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks }],
    }).commands[0]!.blocks as HttpRequestBlock[];

  it("keeps a preset with known fields and camel-cases the secret name", () => {
    const blocks = parseBlocks([
      {
        id: "h",
        type: "http_request",
        method: "GET",
        url: "",
        body: "",
        variable: "r",
        preset: "openai",
        presetFields: { model: "gpt-4o", prompt: "Hi", apiKey: "openai_key", bogus: "drop" },
      },
    ]);
    expect(blocks[0]).toMatchObject({
      preset: "openai",
      presetFields: { model: "gpt-4o", prompt: "Hi", apiKey: "openai_key" },
    });
  });

  it("drops an unknown preset and keeps the manual block valid", () => {
    const blocks = parseBlocks([
      {
        id: "h",
        type: "http_request",
        method: "POST",
        url: "https://x",
        body: "",
        variable: "",
        preset: "nope",
      },
    ]);
    expect(blocks[0]).toMatchObject({ method: "POST", url: "https://x" });
    expect(blocks[0]!.preset).toBeUndefined();
  });

  it("normalizes headers: trims line breaks, caps the count, drops empty names", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ name: `X-${i}`, value: "v" }));
    const blocks = parseBlocks([
      {
        id: "h",
        type: "http_request",
        method: "GET",
        url: "https://x",
        body: "",
        variable: "",
        headers: [
          { name: " X-Key\r\nInjected ", value: "a\nb" },
          { name: " ", value: "drop" },
          { name: 42, value: null },
          ...many,
        ],
      },
    ]);
    const headers = blocks[0]!.headers!;
    expect(headers[0]).toEqual({ name: "X-KeyInjected", value: "ab" });
    expect(headers.length).toBeLessThanOrEqual(20);
  });

  it("keeps old blocks without the new fields unchanged", () => {
    const blocks = parseBlocks([
      {
        id: "h",
        type: "http_request",
        method: "POST",
        url: "https://x",
        body: "{}",
        variable: "r",
      },
    ]);
    expect(blocks[0]).toEqual({
      id: "h",
      type: "http_request",
      method: "POST",
      url: "https://x",
      body: "{}",
      variable: "r",
    });
  });
});

describe("flowSecretRefs with presets and headers", () => {
  it("collects preset auth secrets and manual header secrets", () => {
    const flow = flowWith([
      httpBlock({
        id: "p",
        preset: "claude",
        presetFields: { prompt: "Hi", apiKey: "ANTHROPIC_API_KEY" },
      }),
      httpBlock({
        id: "m",
        url: "https://x",
        headers: [{ name: "Authorization", value: "Bearer {secret:MANUAL_KEY}" }],
      }),
    ]);
    expect(flowSecretRefs(flow)).toEqual(
      expect.arrayContaining(["ANTHROPIC_API_KEY", "MANUAL_KEY"]),
    );
  });
});

describe("codegen with presets and headers", () => {
  it("keeps the historical call shape without headers", () => {
    const files = generateBotFiles("demo", flowWith([httpBlock()]), "single");
    expect(files["bot.py"]).toContain('await http_request("GET", "https://api.example.com")');
    expect(files["bot.py"]).not.toContain(
      'await http_request("GET", "https://api.example.com", headers=',
    );
  });

  it("passes manual headers through fmt and fmt_secrets", () => {
    const files = generateBotFiles(
      "demo",
      flowWith([
        httpBlock({
          method: "POST",
          body: '{"a":"{name}"}',
          headers: [
            { name: "X-Key", value: "{secret:TOKEN}" },
            { name: "X-User", value: "{name}" },
          ],
        }),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain(
      'headers={"X-Key": fmt_secrets("{secret:TOKEN}"), "X-User": fmt("{name}", uvars)}',
    );
    expect(py).toContain("headers: dict | None = None");
    expect(files[".env"]).toContain("TOKEN=");
  });

  it("builds the preset request into the generated call", () => {
    const files = generateBotFiles(
      "demo",
      flowWith([
        httpBlock({
          preset: "openai",
          presetFields: { model: "gpt-4o-mini", prompt: "Say hi", apiKey: "OPENAI_API_KEY" },
          variable: "answer",
        }),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("https://api.openai.com/v1/chat/completions");
    expect(py).toContain('"Bearer {secret:OPENAI_API_KEY}"');
    expect(py).toContain('uvars["answer"] = await http_request(');
    expect(files[".env"]).toContain("OPENAI_API_KEY=");
  });

  it("works on Discord too", () => {
    const files = generateBotFiles(
      "demo",
      flowWith([
        httpBlock({
          preset: "notion",
          presetFields: { pageId: "p1", title: "T", content: "", token: "NOTION_TOKEN" },
        }),
      ]),
      "single",
      "discord",
    );
    expect(files["bot.py"]).toContain("https://api.notion.com/v1/pages");
    expect(files["bot.py"]).toContain('"Notion-Version": "2022-06-28"');
  });
});

describe("simulator with presets and headers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("runs a preset request through the browser fetch with its headers", async () => {
    const fetchMock = vi.fn(async () => new Response("sheet-ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const flow = flowWith([
      httpBlock({
        preset: "google_sheets",
        presetFields: { spreadsheetId: "sheet1", sheet: "Sheet1", values: "a\nb", apiKey: "" },
        variable: "r",
      }),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    expect(engine.getSnapshot().vars["r"]).toBe("sheet-ok");
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toContain("sheets.googleapis.com");
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("sends manual headers and routes header secrets through the proxy", async () => {
    const fetchMock = vi.fn(async () => new Response("manual-ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const flow = flowWith([
      httpBlock({
        method: "POST",
        headers: [{ name: "X-Key", value: "plain" }],
        body: "{}",
        variable: "r",
      }),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/start");
    expect(engine.getSnapshot().vars["r"]).toBe("manual-ok");
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["X-Key"]).toBe("plain");

    const httpProxy = vi.fn(async () => ({ status: 200, ok: true, body: "proxied" }));
    const secretFlow = flowWith([
      httpBlock({
        preset: "openai",
        presetFields: { prompt: "Hi", apiKey: "OPENAI_API_KEY" },
        variable: "r",
      }),
    ]);
    const proxied = new FlowSimulator("telegram", { delayScale: 0, httpProxy });
    proxied.restart(secretFlow);
    await proxied.sendText(secretFlow, "/start");
    expect(httpProxy).toHaveBeenCalled();
    const req = (
      httpProxy.mock.calls[0] as unknown as [{ headers?: { name: string; value: string }[] }]
    )[0];
    expect(req.headers).toContainEqual({
      name: "Authorization",
      value: "Bearer {secret:OPENAI_API_KEY}",
    });
    expect(proxied.getSnapshot().vars["r"]).toBe("proxied");
  });
});

function pickPreset(container: HTMLElement, label: string) {
  const trigger = Array.from(container.querySelectorAll('[role="combobox"]')).at(-1) as HTMLElement;
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  fireEvent.click(trigger);
  const option = Array.from(document.querySelectorAll('[role="option"]')).find(
    (el) => el.textContent === label,
  ) as HTMLElement;
  fireEvent.pointerUp(option, { button: 0, pointerType: "mouse" });
  fireEvent.click(option);
}

function EditorHarness({ initial }: { initial: HttpRequestBlock }) {
  const [block, setBlock] = useState<HttpRequestBlock>(initial);
  return (
    <div>
      <HttpRequestEditor
        cid="c1"
        b={block}
        upd={(fn) =>
          setBlock((prev) => {
            const next = structuredClone(prev);
            fn(next);
            return next;
          })
        }
      />
      <pre data-testid="state">{JSON.stringify(block)}</pre>
    </div>
  );
}

describe("HttpRequestEditor presets", () => {
  it("shows preset fields with hints and a prefilled secret name", () => {
    const view = render(
      <LocaleProvider initialLocale="en">
        <EditorHarness initial={httpBlock()} />
      </LocaleProvider>,
    );
    pickPreset(view.container, "OpenAI (GPT)");
    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as HttpRequestBlock;
    expect(state.preset).toBe("openai");
    expect(state.presetFields?.["apiKey"]).toBe("OPENAI_API_KEY");
    expect(state.presetFields?.["model"]).toBe("gpt-4o-mini");
    expect(screen.getByText(/Chat Completions/)).toBeTruthy();
    expect(screen.getByPlaceholderText(/Prompt for the model/)).toBeTruthy();
    expect(screen.getByText("Model")).toBeTruthy();
    view.unmount();
    expect(screen.queryByPlaceholderText(/Prompt for the model/)).toBeNull();
  });

  it("edits preset text fields", () => {
    const view = render(
      <LocaleProvider initialLocale="en">
        <EditorHarness
          initial={httpBlock({ preset: "notion", presetFields: { token: "NOTION_TOKEN" } })}
        />
      </LocaleProvider>,
    );
    fireEvent.change(screen.getByPlaceholderText(/Parent page ID/), {
      target: { value: "page-9" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Page title/), { target: { value: "My page" } });
    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as HttpRequestBlock;
    expect(state.presetFields).toMatchObject({ pageId: "page-9", title: "My page" });
    view.unmount();
  });

  it("adds and removes manual headers", () => {
    const view = render(
      <LocaleProvider initialLocale="en">
        <EditorHarness initial={httpBlock()} />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByText("+ Header"));
    fireEvent.change(screen.getByPlaceholderText(/Header name/), { target: { value: "X-Key" } });
    fireEvent.change(screen.getByPlaceholderText(/Value, may use/), {
      target: { value: "{secret:TOKEN}" },
    });
    let state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as HttpRequestBlock;
    expect(state.headers).toEqual([{ name: "X-Key", value: "{secret:TOKEN}" }]);
    fireEvent.click(screen.getByRole("button", { name: "Remove header" }));
    state = JSON.parse(screen.getByTestId("state").textContent ?? "{}") as HttpRequestBlock;
    expect(state.headers).toEqual([]);
    view.unmount();
  });

  it("keeps preset field text in Russian", () => {
    expect(ru.blocks.httpRequest.presetLabel).toBe("Интеграция");
    expect(ru.blocks.httpRequest.presets.openai.name).toBe("OpenAI (GPT)");
    expect(en.blocks.httpRequest.presets.claude.hint).toContain("Messages API");
  });
});
