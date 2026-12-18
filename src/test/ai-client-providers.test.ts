import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateAiResponse } = await import("@/lib/openrouter.server");
const { AI_DEFAULT_MODELS } = await import("@/lib/ai-providers");

const originalCwd = process.cwd();
let tempDirs: string[] = [];

const validAnswer = JSON.stringify({ reply: "hello", operations: [] });

function completion(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function anthropicAnswer(input: unknown) {
  return new Response(
    JSON.stringify({ content: [{ type: "tool_use", name: "ai_response", input }] }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );
}

describe("AI client providers", () => {
  beforeEach(() => {
    // An empty working directory keeps the .env fallback out of the test.
    const dir = mkdtempSync(path.join(tmpdir(), "ai-providers-"));
    tempDirs.push(dir);
    process.chdir(dir);
    delete process.env["ANTHROPIC_API_KEY"];
    delete process.env["OPENAI_API_KEY"];
    delete process.env["OPENROUTER_API_KEY"];
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    process.chdir(originalCwd);
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    tempDirs = [];
    vi.unstubAllGlobals();
    delete process.env["ANTHROPIC_API_KEY"];
    delete process.env["OPENAI_API_KEY"];
    delete process.env["OPENROUTER_API_KEY"];
  });

  it("calls the Anthropic API with a forced tool when Claude is selected", async () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(anthropicAnswer({ reply: "hello", operations: [] }));

    await expect(
      generateAiResponse(
        [
          { role: "system", content: "rules" },
          { role: "user", content: "hi" },
        ],
        {
          provider: "claude",
          model: "claude-sonnet-4-5",
        },
      ),
    ).resolves.toEqual({ reply: "hello", operations: [] });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.model).toBe("claude-sonnet-4-5");
    expect(body.system).toBe("rules");
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
    expect(body.tool_choice).toEqual({ type: "tool", name: "ai_response" });
    expect(body.tools[0].input_schema).toMatchObject({ type: "object" });
  });

  it("parses a Claude text answer holding JSON", async () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant";
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ content: [{ type: "text", text: validAnswer }] }), {
        status: 200,
      }),
    );

    const answer = await generateAiResponse([{ role: "user", content: "hi" }], {
      provider: "claude",
      model: "",
    });
    expect(answer.reply).toBe("hello");
  });

  it("uses the provider default Claude model when none is chosen", async () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(anthropicAnswer({ reply: "hello", operations: [] }));

    await generateAiResponse([{ role: "user", content: "hi" }], { provider: "claude", model: "" });
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body));
    expect(body.model).toBe(AI_DEFAULT_MODELS.claude);
  });

  it("calls the OpenAI API with strict JSON output", async () => {
    process.env["OPENAI_API_KEY"] = "sk-openai";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));

    await expect(
      generateAiResponse([{ role: "user", content: "hi" }], {
        provider: "openai",
        model: "gpt-4.1",
      }),
    ).resolves.toEqual({ reply: "hello", operations: [] });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer sk-openai" });
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.model).toBe("gpt-4.1");
    expect(body.response_format.json_schema.strict).toBe(true);
    // OpenAI reasoning models reject a custom temperature.
    expect(body.temperature).toBeUndefined();
  });

  it("sends an explicitly selected OpenRouter model", async () => {
    process.env["OPENROUTER_API_KEY"] = "sk-or";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));

    await generateAiResponse([{ role: "user", content: "hi" }], {
      provider: "openrouter",
      model: "deepseek/deepseek-r1-0528:free",
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer sk-or" });
    expect(JSON.parse(String((init as RequestInit).body)).model).toBe(
      "deepseek/deepseek-r1-0528:free",
    );
  });

  it("passes a request timeout signal to the provider", async () => {
    process.env["OPENROUTER_API_KEY"] = "sk-or";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));

    await generateAiResponse([{ role: "user", content: "hi" }], {
      provider: "openrouter",
      model: "",
    });

    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal!.aborted).toBe(false);
  });

  it("requires the key of the selected provider, not another provider's key", async () => {
    process.env["OPENROUTER_API_KEY"] = "sk-or";
    await expect(
      generateAiResponse([{ role: "user", content: "hi" }], { provider: "claude", model: "" }),
    ).rejects.toThrow(/aiNotConfigured/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a missing model answer from Claude as a structured-output error", async () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ content: [] }), { status: 200 }));

    await expect(
      generateAiResponse([{ role: "user", content: "hi" }], { provider: "claude", model: "" }),
    ).rejects.toThrow(/aiStructuredOutput/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
