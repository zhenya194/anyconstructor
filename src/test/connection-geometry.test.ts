import { describe, expect, it } from "vitest";

import { readPortPosition } from "@/components/editor/connection-geometry";

describe("readPortPosition", () => {
  it("returns null when the port is not rendered", () => {
    const plane = document.createElement("div");
    expect(readPortPosition(plane, "missing", "in", 1)).toBeNull();
  });
});
