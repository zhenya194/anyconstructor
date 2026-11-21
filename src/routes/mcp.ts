import { createFileRoute } from "@tanstack/react-router";

/**
 * MCP endpoint for external AI clients (Streamable HTTP, stateless).
 * Authenticate with `Authorization: Bearer <token>`; tokens are issued on the
 * account settings page.
 */
export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMcpRequest } = await import("@/lib/mcp.server");
        return handleMcpRequest(request);
      },
      GET: () =>
        new Response("Method Not Allowed", {
          status: 405,
          headers: { allow: "POST" },
        }),
    },
  },
});
