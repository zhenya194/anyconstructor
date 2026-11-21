/**
 * Server-side MCP endpoint (Streamable HTTP, stateless) mounted at `/mcp`.
 *
 * The user creates a personal token in the account settings and points their
 * own AI client (Claude Desktop, Cursor, …) at `https://<host>/mcp` with an
 * `Authorization: Bearer <token>` header. Tools expose the same bot flows the
 * visual editor works with, so the AI can read and rewrite them.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import { MAX_FLOW_BYTES } from "./bots";
import { parseFlow } from "./flow";

const SERVER_INFO = { name: "botforge", version: "1.0.0" } as const;

const INSTRUCTIONS = `BotForge MCP gives you read/write access to the user's Telegram/Discord bots.

Workflow: call list_bots, then get_bot to fetch a bot's full "flow" JSON, modify it, and save the
complete flow back with update_bot_flow. Always send the whole flow, not a patch.

Flow shape:
- commands: [{ id, trigger: "command" | "message" | "callback", name, description, blocks }]
- init: bot-level blocks (admin, commands_menu, db_init)
- blocks: container blocks (fsm_if, fsm_listen, admin_if) carry a nested "blocks" array
- layout: editor grid cells by block id; it is re-computed on save, so you may keep it as-is.

Keep existing ids when editing. update_bot_flow normalizes and validates the flow; if it returns
an error, fix the JSON and retry. Respect the bot platform: reply_keyboard, remove_keyboard, poll,
quiz, fsm_* and commands_menu are Telegram-only; embed, set_role and select_menu are Discord-only.`;

type User = { id: string; email: string };

function json(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

function toolError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

/** Rejects flows above the same cap the editor enforces. */
function checkFlowSize(flow: unknown): void {
  let size = 0;
  try {
    size = JSON.stringify(flow ?? null)?.length ?? 0;
  } catch {
    size = MAX_FLOW_BYTES + 1;
  }
  if (size > MAX_FLOW_BYTES) {
    throw new Error(`Flow is too large (limit: ${MAX_FLOW_BYTES} bytes).`);
  }
}

function createServer(user: User): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  server.registerTool(
    "list_bots",
    {
      title: "List bots",
      description:
        "List the bots available to this account (owned and shared) with their ids, names and platforms.",
    },
    async () => {
      try {
        const db = await import("./db.server");
        const bots = db.listBots(user.id).map((bot) => ({
          id: bot.id,
          name: bot.name,
          platform: bot.platform,
          is_active: bot.is_active,
          role: bot.role,
        }));
        return json(bots);
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "get_bot",
    {
      title: "Get bot",
      description:
        "Return one bot's name, platform and full editable flow JSON. Use this before changing anything.",
      inputSchema: { botId: z.string().describe("Bot id from list_bots") },
    },
    async ({ botId }) => {
      try {
        const db = await import("./db.server");
        const bot = db.getBot(user.id, botId);
        if (!bot) throw new Error("Bot not found or access denied.");
        return json({
          id: bot.id,
          name: bot.name,
          platform: bot.platform,
          flow: parseFlow(bot.flow),
        });
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "update_bot_flow",
    {
      title: "Update bot flow",
      description:
        "Replace a bot's whole flow with the given flow JSON. Use ids from get_bot; the flow is validated and normalized before saving.",
      inputSchema: {
        botId: z.string().describe("Bot id from list_bots"),
        flow: z
          .record(z.string(), z.unknown())
          .describe("Complete flow object: { commands: [...], init: [...], layout: {...} }"),
      },
    },
    async ({ botId, flow }) => {
      try {
        checkFlowSize(flow);
        const normalized = parseFlow(flow);
        const db = await import("./db.server");
        db.updateBotFlow(user.id, botId, normalized);
        return json({ ok: true, flow: normalized });
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "rename_bot",
    {
      title: "Rename bot",
      description: "Change a bot's display name.",
      inputSchema: {
        botId: z.string().describe("Bot id from list_bots"),
        name: z.string().min(1).max(80).describe("New bot name"),
      },
    },
    async ({ botId, name }) => {
      try {
        const trimmed = name.trim();
        if (!trimmed) throw new Error("Bot name is required.");
        const db = await import("./db.server");
        db.updateBotName(user.id, botId, trimmed);
        return json({ ok: true, name: trimmed });
      } catch (err) {
        return toolError(err);
      }
    },
  );

  return server;
}

function unauthorized(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Missing or invalid MCP token." },
      id: null,
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": 'Bearer realm="BotForge MCP"',
      },
    },
  );
}

function readBearer(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

/** Entry point for the `/mcp` route: authenticates and serves one MCP request. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
  }
  const token = readBearer(request);
  if (!token) return unauthorized();

  const db = await import("./db.server");
  const user = db.findUserByMcpToken(token);
  if (!user) return unauthorized();

  const server = createServer(user);
  // No sessionIdGenerator = stateless mode: every POST carries a complete
  // JSON-RPC exchange, so no server-side session registry is needed.
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
