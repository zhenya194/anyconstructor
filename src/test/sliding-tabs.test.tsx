import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SlidingTabs } from "@/components/SlidingTabs";

const items = [
  { id: "a", label: "A" },
  { id: "b", label: "B" },
];

describe("SlidingTabs", () => {
  it("skips measuring a value whose button is not rendered", () => {
    expect(() =>
      render(<SlidingTabs items={items} value={"missing" as never} onChange={() => {}} />),
    ).not.toThrow();
  });

});
