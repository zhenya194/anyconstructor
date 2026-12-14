import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { DEFAULT_AI_MODEL, generateAiResponse } = await import("@/lib/openrouter.server");

const originalCwd = process.cwd();
const tempDirs: string[] = [];

/** Points process.cwd() at a temp dir holding the given .env content. */
function useEnvFile(content: string | null): void {
  const dir = mkdtempSync(path.join(tmpdir(), "openrouter-test-"));
  tempDirs.push(dir);
  if (content !== null) writeFileSync(path.join(dir, ".env"), content);
  process.chdir(dir);
}

function completion(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const validAnswer = JSON.stringify({ reply: "hello", operations: [] });

describe("openrouter client", () => {
  beforeEach(() => {
    delete process.env["OPENROUTER_API_KEY"];
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    process.chdir(originalCwd);
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    vi.unstubAllGlobals();
    delete process.env["OPENROUTER_API_KEY"];
  });

  it("sends the schema request and parses a fenced answer", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion("```json\n" + validAnswer + "\n```"));

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).resolves.toEqual({
      reply: "hello",
      operations: [],
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/chat/completions");
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.model).toBe(DEFAULT_AI_MODEL);
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.provider).toEqual({ require_parameters: true });
  });

  it("uses the key from the .env file when the env is empty", async () => {
    useEnvFile(["# comment", "OPENROUTER_API_KEY='file-key'", "OTHER=1"].join("\n"));
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));

    await generateAiResponse([{ role: "user", content: "hi" }]);

    const [, init] = fetchMock.mock.calls[0]!;
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer file-key" });
    // The model comes only from the admin settings, never from the env file.
    expect(JSON.parse(String((init as RequestInit).body)).model).toBe(DEFAULT_AI_MODEL);
  });

  it("ignores a model set in the environment or .env file", async () => {
    useEnvFile(["OPENROUTER_API_KEY=plain-key", "OPENROUTER_MODEL=env/model"].join("\n"));
    process.env["OPENROUTER_MODEL"] = "env/model";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));

    await generateAiResponse([{ role: "user", content: "hi" }]);

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String((init as RequestInit).body)).model).toBe(DEFAULT_AI_MODEL);
    delete process.env["OPENROUTER_MODEL"];
  });

  it("reads unquoted values, skips empty ones and reads text parts", async () => {
    useEnvFile(["OPENROUTER_API_KEY=plain-key"].join("\n"));
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      completion([{ text: validAnswer.slice(0, 10) }, validAnswer.slice(10)]),
    );

    const answer = await generateAiResponse([{ role: "user", content: "hi" }]);
    expect(answer.reply).toBe("hello");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/chat/completions");
    expect(JSON.parse(String((init as RequestInit).body)).model).toBe(DEFAULT_AI_MODEL);
  });

  it("treats an empty key in .env as missing", async () => {
    useEnvFile(["OPENROUTER_API_KEY="].join("\n"));
    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiNotConfigured/,
    );

    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(completion(validAnswer));
    await generateAiResponse([{ role: "user", content: "hi" }]);
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body)).model).toBe(
      DEFAULT_AI_MODEL,
    );
  });

  it("fails without a key when there is no readable .env", async () => {
    useEnvFile(null);
    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiNotConfigured/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("survives an error response whose body cannot be read", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: () => Promise.reject(new Error("unreadable body")),
    } as unknown as Response);

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiUnavailable/,
    );
  });

  it("treats a 4xx answer as permanent", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 400 }));

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiUnavailable/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a transient 5xx answer once and then succeeds", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response("boom", { status: 502 }))
      .mockResolvedValueOnce(completion(validAnswer));

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).resolves.toEqual({
      reply: "hello",
      operations: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports aiUnavailable when the 5xx answer repeats", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(new Response("boom", { status: 503 }));

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiUnavailable/,
    );
  });

  it("retries network failures and keeps a structured-output error", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(completion("not json"));

    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      /aiStructuredOutput/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps every empty or invalid answer to a structured-output error", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);

    const answers = [
      new Response("not json at all", { status: 200 }),
      completion(null),
      completion({ choices: null }),
      completion({ choices: [{ message: { content: "" } }] }),
      completion([]),
      completion([{ text: 42 }]),
      completion(["plain part", null, { text: "more" }]),
      completion(JSON.stringify({ reply: "", operations: [] })),
    ];

    for (const answer of answers) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(answer).mockResolvedValueOnce(completion("{}"));
      await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
        /appError:aiStructuredOutput/,
      );
    }
  });

  it("accepts operations with defaults filled in", async () => {
    useEnvFile(null);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(
      completion(
        JSON.stringify({
          reply: "done",
          operations: [{ op: "add_command", trigger: "command", name: "/start" }],
        }),
      ),
    );

    const answer = await generateAiResponse([{ role: "user", content: "hi" }]);
    expect(answer.operations[0]).toMatchObject({ op: "add_command", description: null });
  });
});
