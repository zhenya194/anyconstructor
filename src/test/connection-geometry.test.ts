import { describe, expect, it } from "vitest";

import {
  getCurveMidpoint,
  getCurvedPath,
  readPortPosition,
} from "@/components/editor/connection-geometry";

describe("curve helpers", () => {
  it("curves sideways when the target is above or to the left", () => {
    const path = getCurvedPath(100, 100, 10, 20);
    expect(path).toContain("C");
    const mid = getCurveMidpoint(100, 100, 10, 20);
    expect(Number.isFinite(mid.x)).toBe(true);
    expect(Number.isFinite(mid.y)).toBe(true);
    expect(getCurvedPath(10, 10, 10, 80)).toContain("C");
    expect(getCurveMidpoint(10, 10, 10, 80).y).toBeGreaterThan(10);
  });
});

describe("readPortPosition", () => {
  it("returns null when the port is not rendered", () => {
    const plane = document.createElement("div");
    expect(readPortPosition(plane, "missing", "in", 1)).toBeNull();
  });
});
