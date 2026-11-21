/**
 * Server functions for personal MCP tokens: the user creates a token in the
 * account page and pastes it into their own AI client (Claude, Cursor, …) to
 * connect to `/mcp`. Only a hash of the token is stored.
 */
import { createServerFn } from "@tanstack/react-start";

import { appError } from "./errors";

export const MAX_MCP_TOKEN_NAME_LENGTH = 60;

export type McpTokenView = {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
};

function parseTokenName(input: unknown): { name: string } {
  const raw = (input as { name?: unknown } | null)?.name;
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw appError("mcpTokenNameRequired");
  if (name.length > MAX_MCP_TOKEN_NAME_LENGTH) {
    throw appError("mcpTokenNameTooLong", MAX_MCP_TOKEN_NAME_LENGTH);
  }
  return { name };
}

function parseTokenId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidMcpTokenId");
  return { id };
}

export const listMcpTokens = createServerFn({ method: "POST" }).handler(
  async (): Promise<McpTokenView[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.listMcpTokens(user.id);
  },
);

/** Creates a token and returns its plaintext value once (it is never shown again). */
export const createMcpToken = createServerFn({ method: "POST" })
  .validator((input: unknown): { name: string } => parseTokenName(input))
  .handler(async ({ data }): Promise<McpTokenView & { token: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const created = db.createMcpToken(user.id, data.name);
    return {
      id: created.id,
      name: created.name,
      created_at: created.created_at,
      last_used_at: created.last_used_at,
      token: created.token,
    };
  });

export const revokeMcpToken = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string } => parseTokenId(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    if (!db.revokeMcpToken(user.id, data.id)) throw appError("invalidMcpTokenId");
    return { ok: true };
  });
