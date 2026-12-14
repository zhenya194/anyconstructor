import { describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  options: undefined as Record<string, unknown> | undefined,
}));

vi.mock("@/routeTree.gen", () => ({ routeTree: { id: "test-tree" } }));

vi.mock("@tanstack/react-router", () => ({
  createRouter: (options: Record<string, unknown>) => {
    hoisted.options = options;
    return { options };
  },
}));

import { getRouter } from "@/router";

describe("router factory", () => {
  it("creates a router per call with a fresh query client", () => {
    const first = getRouter();
    const second = getRouter();

    expect(first).not.toBe(second);
    expect(hoisted.options).toMatchObject({
      routeTree: { id: "test-tree" },
      scrollRestoration: true,
      defaultPreloadStaleTime: 0,
    });

    const context = hoisted.options?.["context"] as { queryClient: unknown };
    expect(context.queryClient).toBeDefined();
    expect((first.options["context"] as { queryClient: unknown }).queryClient).not.toBe(
      (second.options["context"] as { queryClient: unknown }).queryClient,
    );
  });
});
