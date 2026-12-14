import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
  enforceRateLimit: vi.fn(),
  listAiMessages: vi.fn(),
  addAiMessage: vi.fn(),
  getAppSetting: vi.fn(() => null),
  saveAppSetting: vi.fn(),
}));

vi.mock("@/lib/openrouter.server", () => ({
  generateAiResponse: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { generateAiResponse } from "@/lib/openrouter.server";
import { applyAiOperations, listAiMessages, sendAiMessage } from "@/lib/ai";
import { parseFlow, uid } from "@/lib/flow";

const user = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  is_admin: false,
};

const bot = {
  id: "b1",
  user_id: "u1",
  name: "Bot",
  platform: "discord",
  username: null,
  flow: parseFlow({ commands: [] }),
  is_active: true,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.requireBotCapability).mockReturnValue({
    bot,
    role: "owner",
    permissions: { host: true, secrets: true, invite: true, data: true, publish: true },
  } as never);
  vi.mocked(db.listAiMessages).mockReturnValue([] as never);
  vi.mocked(db.addAiMessage).mockReturnValue(undefined as never);
});

describe("AI assistant server functions", () => {
  it("lists the assistant history after an access check", async () => {
    vi.mocked(db.listAiMessages).mockReturnValue([{ role: "user", content: "hi" }] as never);
    await expect(callServerFn(listAiMessages, { botId: "b1" })).resolves.toEqual([
      { role: "user", content: "hi" },
    ]);
    expect(db.requireBotAccess).toHaveBeenCalledWith("u1", "b1");
  });

  it("validates the bot id and the session", async () => {
    expect(await errorCodeOf(listAiMessages, { botId: "" })).toBe("invalidBotId");
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listAiMessages, { botId: "b1" })).toBe("unauthorized");
  });

  it("rejects a signed-out send", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(sendAiMessage, { botId: "b1", message: "hi" })).toBe("unauthorized");
  });

  it("validates the prompt", async () => {
    expect(await errorCodeOf(sendAiMessage, { botId: "b1" })).toBe("messageEmpty");
    expect(await errorCodeOf(sendAiMessage, { botId: "b1", message: "x".repeat(4001) })).toBe(
      "messageTooLong",
    );
  });

  it("requires the edit capability and rate-limits each call", async () => {
    vi.mocked(db.requireBotCapability).mockReturnValue({} as never);
    vi.mocked(generateAiResponse).mockResolvedValue({ reply: "ok", operations: [] } as never);

    vi.mocked(db.requireBotCapability).mockReturnValue({
      bot,
      role: "viewer",
      permissions: { host: false, secrets: false, invite: false, data: false, publish: false },
    } as never);

    await callServerFn(sendAiMessage, { botId: "b1", message: "hello" });

    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "edit");
    expect(db.enforceRateLimit).toHaveBeenCalledWith("ai:u1", expect.anything());
  });

  it("returns the reply, the proposed flow and the applied-op counts", async () => {
    vi.mocked(generateAiResponse).mockResolvedValue({
      reply: "Added a command",
      operations: [{ op: "add_command", name: "hello" }],
    } as never);

    const result = await callServerFn<{
      reply: string;
      flow: { commands: { name: string }[] };
      appliedOps: number;
      skippedOps: number;
    }>(sendAiMessage, { botId: "b1", message: "add /hello" });

    expect(result.reply).toBe("Added a command");
    expect(result.appliedOps).toBe(1);
    expect(result.skippedOps).toBe(0);
    expect(result.flow.commands.map((c) => c.name)).toContain("hello");
    expect(db.addAiMessage).toHaveBeenCalledWith("b1", "u1", "user", "add /hello");
    expect(db.addAiMessage).toHaveBeenCalledWith("b1", "u1", "assistant", "Added a command");

    const prompt = vi.mocked(generateAiResponse).mock.calls[0]![0];
    expect(prompt[0]!.content).toContain("discord");
    expect(prompt.at(-1)).toEqual({ role: "user", content: "add /hello" });
    // Provider and model come from the admin settings; the default is OpenRouter.
    expect(vi.mocked(generateAiResponse).mock.calls[0]![1]).toEqual({
      provider: "openrouter",
      model: "",
    });
  });

  it("includes the recent history in the model prompt", async () => {
    vi.mocked(db.listAiMessages).mockReturnValue([
      { role: "user", content: "earlier question" },
      { role: "assistant", content: "earlier answer" },
    ] as never);
    vi.mocked(generateAiResponse).mockResolvedValue({ reply: "ok", operations: [] } as never);

    await callServerFn(sendAiMessage, { botId: "b1", message: "follow up" });

    const prompt = vi.mocked(generateAiResponse).mock.calls[0]![0];
    expect(prompt.map((m) => m.content)).toContain("earlier question");
    expect(prompt.map((m) => m.content)).toContain("earlier answer");
  });

  it("propagates model failures without writing history", async () => {
    vi.mocked(generateAiResponse).mockRejectedValue(new Error("appError:aiUnavailable") as never);
    expect(await errorCodeOf(sendAiMessage, { botId: "b1", message: "hi" })).toBe("aiUnavailable");
    expect(db.addAiMessage).not.toHaveBeenCalled();
  });
});

describe("AI operation edge cases", () => {
  it("skips operations with missing ids or invalid JSON", () => {
    const flow = parseFlow({ commands: [] });
    const result = applyAiOperations(flow, [
      { op: "delete_block" },
      { op: "update_block", blockId: "x", patchJson: "{bad" },
      { op: "add_init", blockJson: "{bad" },
      { op: "delete_init", initId: "missing" },
    ] as never);
    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(4);
  });

  it("adds a block under a nested container", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "f1",
              type: "fsm_if",
              step: "s1",
              blocks: [],
            },
          ],
        },
      ],
    });
    const result = applyAiOperations(flow, [
      {
        op: "add_block",
        commandId: "c1",
        parentBlockId: "f1",
        blockJson: JSON.stringify({ type: "message", text: "nested" }),
      },
    ] as never);
    expect(result.applied).toBe(1);
    const nested = result.flow.commands[0]!.blocks[0] as { blocks: { text?: string }[] };
    expect(nested.blocks[0]!.text).toBe("nested");
  });

  it("skips adding a block to a non-container parent", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [{ id: "b1", type: "message", text: "hi" }],
        },
      ],
    });
    const result = applyAiOperations(flow, [
      {
        op: "add_block",
        commandId: "c1",
        parentBlockId: "b1",
        blockJson: JSON.stringify({ type: "message", text: "nested" }),
      },
    ] as never);
    expect(result.skipped).toBe(1);
  });

  it("updates and deletes init blocks", () => {
    const flow = parseFlow({ init: [{ id: "i1", type: "admin", admins: [] }] });
    expect(uid()).toBeTruthy();

    const updated = applyAiOperations(flow, [
      {
        op: "update_init",
        initId: "i1",
        patchJson: JSON.stringify({ admins: [{ userId: "42", permissions: ["stats"] }] }),
      },
    ] as never);
    expect(updated.applied).toBe(1);

    const deleted = applyAiOperations(updated.flow, [{ op: "delete_init", initId: "i1" }] as never);
    expect(deleted.applied).toBe(1);
    expect(deleted.flow.init).toHaveLength(0);
  });
});
