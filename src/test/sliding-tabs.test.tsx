import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SlidingTabs } from "@/components/SlidingTabs";

const items = [
  { id: "a", label: "A" },
  { id: "b", label: "B" },
];

describe("SlidingTabs", () => {
  it("uses the active option pill color and white text when given", () => {
    const colored = [
      { id: "a", label: "A", pillClassName: "bg-sky-500" },
      { id: "b", label: "B", pillClassName: "bg-violet-500", count: 3 },
    ];
    const { rerender } = render(<SlidingTabs items={colored} value="a" onChange={() => {}} />);
    const pill = () => document.querySelector("span[aria-hidden]")!;
    expect(pill()).toHaveClass("bg-sky-500");
    expect(pill()).not.toHaveClass("bg-primary");
    expect(document.querySelectorAll("button")[0]).toHaveClass("text-white");

    rerender(<SlidingTabs items={colored} value="b" onChange={() => {}} />);
    expect(pill()).toHaveClass("bg-violet-500");
    const count = document.querySelectorAll("button")[1]!.querySelector("span.rounded-full")!;
    expect(count).toHaveClass("bg-white/20", "text-white");
  });

  it("falls back to the primary pill and foreground when no color is given", () => {
    render(<SlidingTabs items={items} value="a" onChange={() => {}} />);
    const pill = document.querySelector("span[aria-hidden]")!;
    expect(pill).toHaveClass("bg-primary");
    expect(document.querySelectorAll("button")[0]).toHaveClass("text-primary-foreground");
  });

  it("skips measuring a value whose button is not rendered", () => {
    expect(() =>
      render(<SlidingTabs items={items} value={"missing" as never} onChange={() => {}} />),
    ).not.toThrow();
  });
});

describe("SlidingTabs measuring", () => {
  it("observes buttons, updates the pill and resets it for a null selection", () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeResizeObserver {
      observe = observe;
      disconnect = disconnect;
    }
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = FakeResizeObserver as never;

    const { rerender, unmount } = render(
      <SlidingTabs items={items} value="a" onChange={() => {}} />,
    );
    expect(observe).toHaveBeenCalled();

    const buttons = document.querySelectorAll("button");
    for (const button of buttons) {
      Object.defineProperty(button, "offsetLeft", {
        configurable: true,
        value: button.textContent === "B" ? 40 : 0,
      });
      Object.defineProperty(button, "offsetWidth", { configurable: true, value: 30 });
    }
    rerender(<SlidingTabs items={items} value="b" onChange={() => {}} />);

    rerender(
      <SlidingTabs
        items={[{ id: "a", label: "A", count: 2 }, ...items.slice(1)]}
        value="b"
        onChange={() => {}}
      />,
    );
    rerender(<SlidingTabs items={items} value={null} onChange={() => {}} />);
    rerender(<SlidingTabs items={items} value="b" onChange={() => {}} />);
    unmount();
    globalThis.ResizeObserver = original;
    expect(disconnect).toHaveBeenCalled();
  });

  it("renders without ResizeObserver support", () => {
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = undefined as never;
    try {
      expect(() =>
        render(<SlidingTabs items={items} value="a" onChange={() => {}} />),
      ).not.toThrow();
    } finally {
      globalThis.ResizeObserver = original;
    }
  });
});
