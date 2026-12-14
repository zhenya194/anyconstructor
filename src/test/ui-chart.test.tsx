import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// ResponsiveContainer has no size in jsdom, so it would render nothing.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  };
});

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

const config = {
  desktop: { label: "Desktop", color: "var(--chart-1)" },
  mobile: { label: "Mobile", theme: { light: "#00f", dark: "#00a" } },
  hidden: { label: "Hidden" },
  bareTheme: { label: "Bare", theme: { light: "#abc", dark: "" } },
} as const;

type TooltipProps = React.ComponentProps<typeof ChartTooltipContent>;
type PayloadItem = NonNullable<TooltipProps["payload"]>;
type LegendPayload = NonNullable<React.ComponentProps<typeof ChartLegendContent>["payload"]>;

const payload = [
  {
    dataKey: "desktop",
    name: "Desktop",
    value: 1200,
    type: "line",
    color: "#f00",
    payload: { fill: "#f00" },
  },
  { dataKey: "mobile", name: "Mobile", value: 800, type: "none", color: "#0f0", payload: {} },
  { name: "plain", value: 0, type: "line", payload: {} },
] as unknown as PayloadItem;

function renderTooltip(props: Record<string, unknown> = {}) {
  return render(
    <ChartContainer config={config}>
      <div>
        chart body
        <ChartTooltipContent active payload={payload} {...props} />
      </div>
    </ChartContainer>,
  );
}

describe("chart container", () => {
  it("renders children and applies a stable chart id", () => {
    const { container } = render(
      <ChartContainer config={config} id="sales" className="chart-extra">
        <div>inner chart</div>
      </ChartContainer>,
    );

    expect(screen.getByText("inner chart")).toBeInTheDocument();
    expect(container.querySelector("[data-chart=chart-sales]")).not.toBeNull();
    expect(container.querySelector("style")).not.toBeNull();
  });

  it("renders generated styles for theme and color entries", () => {
    const { container } = render(<ChartStyle id="sales" config={config} />);
    const css = container.querySelector("style")?.innerHTML ?? "";
    expect(css).toContain("--color-desktop: var(--chart-1)");
    expect(css).toContain("--color-mobile: #00f");
    expect(css).toContain("--color-bareTheme: #abc");
    expect(css).toContain(".dark [data-chart=sales]");
  });

  it("renders nothing when no entry has a color or theme", () => {
    const { container } = render(<ChartStyle id="none" config={{ only: { label: "Only" } }} />);
    expect(container.querySelector("style")).toBeNull();
  });

  it("throws when the tooltip is used outside a container", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<ChartTooltipContent active payload={payload} />)).toThrow(
      /ChartContainer/,
    );
    spy.mockRestore();
  });
});

describe("chart tooltip", () => {
  it("renders the label, icon and formatted values", () => {
    renderTooltip({ label: "March", nameKey: "dataKey" });
    expect(screen.getByText("March")).toBeInTheDocument();
    expect(screen.getByText("Desktop")).toBeInTheDocument();
    // The tooltip formats values with toLocaleString(), so the grouping
    // separator depends on the runtime locale ("1,200" in en-US, "1 200" in
    // ru-RU, ...). Build the expected string the same way and apply the same
    // whitespace normalisation Testing Library uses before comparing.
    const formatted = (1200).toLocaleString().replace(/\s+/g, " ");
    expect(screen.getByText(formatted)).toBeInTheDocument();
  });

  it("renders a custom icon and hides the indicator", () => {
    function Icon() {
      return <span data-testid="dot-icon" />;
    }
    const withIcon = { ...config, desktop: { label: "Desktop", icon: Icon } };
    render(
      <ChartContainer config={withIcon}>
        <ChartTooltipContent active payload={payload} hideIndicator nameKey="dataKey" />
      </ChartContainer>,
    );
    expect(screen.getByTestId("dot-icon")).toBeInTheDocument();
  });

  it("renders dashed and line indicators with nested labels", () => {
    const single = [payload![0]] as unknown as PayloadItem;
    const { rerender } = render(
      <ChartContainer config={config}>
        <ChartTooltipContent active payload={single} indicator="dashed" label="March" />
      </ChartContainer>,
    );
    expect(screen.getAllByText("March").length).toBeGreaterThan(0);

    rerender(
      <ChartContainer config={config}>
        <ChartTooltipContent active payload={single} indicator="line" label="March" />
      </ChartContainer>,
    );
    expect(screen.getAllByText("March").length).toBeGreaterThan(0);
  });

  it("uses a formatter when it is provided", () => {
    const formatter = (value: unknown) => <span>{`formatted:${String(value)}`}</span>;
    renderTooltip({ formatter });
    expect(screen.getByText("formatted:1200")).toBeInTheDocument();
  });

  it("uses a custom label formatter", () => {
    const labelFormatter = (value: unknown) => `Label: ${String(value)}`;
    renderTooltip({ label: "March", labelFormatter });
    expect(screen.getByText("Label: March")).toBeInTheDocument();
  });

  it("returns nothing when inactive, without payload or when the label is hidden", () => {
    const { rerender } = renderTooltip({ active: false });
    expect(screen.queryByText("Desktop")).toBeNull();

    rerender(
      <ChartContainer config={config}>
        <ChartTooltipContent active />
      </ChartContainer>,
    );
    expect(screen.queryByText("Desktop")).toBeNull();

    rerender(
      <ChartContainer config={config}>
        <ChartTooltipContent active payload={payload} hideLabel />
      </ChartContainer>,
    );
    expect(screen.queryByText("March")).toBeNull();
  });

  it("falls back for unknown keys, missing values and empty labels", () => {
    const oddPayload = [
      { type: "none" },
      { name: "nolabel", type: "none" },
      { name: "desktop", value: 5, type: "line", payload: { desktop: "mobile" } },
      { name: "name", value: 2, type: "line", payload: { name: 42 } },
      { name: "unknown", value: 1, type: "line", payload: {} },
      { name: "novalue", type: "line", payload: {} },
      { type: "line", value: 4, payload: {} },
    ] as unknown as PayloadItem;
    const formatter = vi.fn(() => <span>formatted row</span>);

    const { rerender } = render(
      <ChartContainer config={config}>
        <ChartTooltipContent active payload={oddPayload} formatter={formatter} label="" />
      </ChartContainer>,
    );
    expect(screen.getAllByText("formatted row").length).toBeGreaterThan(0);
    expect(screen.queryByText("value")).toBeNull();

    rerender(
      <ChartContainer config={config}>
        <ChartTooltipContent active payload={oddPayload} label="March" />
      </ChartContainer>,
    );
    expect(screen.getByText("Mobile")).toBeInTheDocument();
    expect(screen.getByText("unknown")).toBeInTheDocument();
  });

  it("renders the recharts tooltip wiring", () => {
    render(
      <ChartContainer config={config}>
        <ChartTooltip content={<div>custom tooltip</div>} />
      </ChartContainer>,
    );
    expect(screen.getByText("custom tooltip")).toBeInTheDocument();
  });
});

describe("chart legend", () => {
  it("renders legend entries with colors and icons", () => {
    function Icon() {
      return <span data-testid="legend-icon" />;
    }
    const withIcon = { ...config, desktop: { label: "Desktop", icon: Icon } };
    const legendPayload = [
      { value: "Desktop", dataKey: "desktop", color: "#f00", type: "line" },
      { value: "Mobile", dataKey: "mobile", color: "#0f0", type: "line" },
      { value: "Hidden", dataKey: "hidden", color: "#00f", type: "none" },
    ] as unknown as LegendPayload;

    render(
      <ChartContainer config={withIcon}>
        <ChartLegendContent payload={legendPayload} verticalAlign="top" nameKey="dataKey" />
      </ChartContainer>,
    );

    expect(screen.getByTestId("legend-icon")).toBeInTheDocument();
    expect(screen.getByText("Mobile")).toBeInTheDocument();
  });

  it("renders plain swatches and hides icons", () => {
    const legendPayload = [
      { value: "Desktop", dataKey: "desktop", color: "#f00" },
    ] as unknown as LegendPayload;

    const { container } = render(
      <ChartContainer config={config}>
        <ChartLegendContent payload={legendPayload} hideIcon />
      </ChartContainer>,
    );
    expect(container.querySelector(".h-2.w-2")).not.toBeNull();
  });

  it("skips primitive legend entries", () => {
    const legendPayload = ["raw", "other"] as unknown as LegendPayload;
    const { container } = render(
      <ChartContainer config={config}>
        <ChartLegendContent payload={legendPayload} />
      </ChartContainer>,
    );
    expect(container.querySelectorAll(".h-2.w-2")).toHaveLength(2);
  });

  it("returns nothing without payload", () => {
    const { container } = render(
      <ChartContainer config={config}>
        <ChartLegendContent />
      </ChartContainer>,
    );
    expect(container.querySelector(".gap-4")).toBeNull();
  });

  it("renders the recharts legend wiring", () => {
    render(
      <ChartContainer config={config}>
        <ChartLegend content={<div>legend content</div>} />
      </ChartContainer>,
    );
    expect(screen.getByText("legend content")).toBeInTheDocument();
  });
});
