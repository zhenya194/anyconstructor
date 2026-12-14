import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const handlers: Record<string, (api: FakeApi) => void> = {};
  const state: { api: FakeApi | null } = { api: null };
  return { handlers, state };
});

type FakeApi = {
  canScrollPrev: () => boolean;
  canScrollNext: () => boolean;
  scrollPrev: () => void;
  scrollNext: () => void;
  on: (name: string, cb: (api: FakeApi) => void) => void;
  off: (name: string, cb: (api: FakeApi) => void) => void;
};

vi.mock("embla-carousel-react", async () => {
  const React = await import("react");
  return {
    default: () => [React.createRef<HTMLDivElement>(), hoisted.state.api],
  };
});

// Import after the mock so the component picks up the fake hook.
const { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } =
  await import("@/components/ui/carousel");

function makeApi(overrides: Partial<FakeApi> = {}): FakeApi & {
  scrollPrev: ReturnType<typeof vi.fn>;
  scrollNext: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
} {
  return {
    canScrollPrev: () => true,
    canScrollNext: () => false,
    scrollPrev: vi.fn(),
    scrollNext: vi.fn(),
    on: (name: string, cb: (api: FakeApi) => void) => {
      hoisted.handlers[name] = cb;
    },
    off: vi.fn(),
    ...overrides,
  } as never;
}

function renderCarousel(props: Record<string, unknown> = {}) {
  return render(
    <Carousel {...props}>
      <CarouselContent>
        <CarouselItem>First slide</CarouselItem>
        <CarouselItem>Second slide</CarouselItem>
      </CarouselContent>
      <CarouselPrevious />
      <CarouselNext />
    </Carousel>,
  );
}

describe("carousel", () => {
  it("connects the api, subscribes to events and scrolls from the buttons", () => {
    const api = makeApi({ canScrollNext: () => true });
    hoisted.state.api = api;
    const setApi = vi.fn();

    renderCarousel({ setApi, opts: { loop: true }, plugins: [] });

    expect(setApi).toHaveBeenCalledWith(api);
    expect(hoisted.handlers["reInit"]).toBeDefined();
    expect(hoisted.handlers["select"]).toBeDefined();

    expect(screen.getByRole("button", { name: "Previous slide" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next slide" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Previous slide" }));
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(api.scrollPrev).toHaveBeenCalledTimes(1);
    expect(api.scrollNext).toHaveBeenCalledTimes(1);

    const region = screen.getByRole("region");
    fireEvent.keyDown(region, { key: "ArrowLeft" });
    fireEvent.keyDown(region, { key: "ArrowRight" });
    fireEvent.keyDown(region, { key: "Enter" });
    expect(api.scrollPrev).toHaveBeenCalledTimes(2);
    expect(api.scrollNext).toHaveBeenCalledTimes(2);
  });

  it("updates the scroll flags on select and unsubscribes on unmount", () => {
    const api = makeApi();
    hoisted.state.api = api;

    const { unmount } = renderCarousel();
    act(() => {
      hoisted.handlers["select"]!(
        makeApi({ canScrollPrev: () => false, canScrollNext: () => true }),
      );
    });

    expect(screen.getByRole("button", { name: "Previous slide" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next slide" })).toBeEnabled();

    unmount();
    expect(api.off).toHaveBeenCalledWith("select", expect.any(Function));
  });

  it("renders without an api and keeps the controls disabled", () => {
    hoisted.state.api = null;
    const setApi = vi.fn();

    renderCarousel({ setApi });
    expect(setApi).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Next slide" })).toBeDisabled();

    fireEvent.keyDown(screen.getByRole("region"), { key: "ArrowRight" });
    expect(screen.getByText("First slide")).toBeInTheDocument();
  });

  it("renders a vertical carousel", () => {
    hoisted.state.api = null;
    renderCarousel({ orientation: "vertical" });
    expect(screen.getAllByRole("group")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Previous slide" }).className).toContain("rotate-90");
  });

  it("ignores select events without an api and derives the orientation from the axis", () => {
    hoisted.state.api = makeApi();
    renderCarousel();

    act(() => hoisted.handlers["select"]!(undefined as never));
    expect(screen.getByText("First slide")).toBeInTheDocument();

    const { rerender } = render(
      <Carousel orientation={"" as never} opts={{ axis: "y" }}>
        <CarouselContent>
          <CarouselItem>Axis slide</CarouselItem>
        </CarouselContent>
      </Carousel>,
    );
    expect(screen.getByText("Axis slide")).toBeInTheDocument();

    rerender(
      <Carousel orientation={"" as never}>
        <CarouselContent>
          <CarouselItem>Default slide</CarouselItem>
        </CarouselContent>
      </Carousel>,
    );
    expect(screen.getByText("Default slide")).toBeInTheDocument();
  });

  it("throws when the parts are used outside a carousel", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<CarouselItem>orphan</CarouselItem>)).toThrow(/within a <Carousel/);
    expect(() => render(<CarouselContent>orphan</CarouselContent>)).toThrow(/within a <Carousel/);
    expect(() => render(<CarouselPrevious />)).toThrow(/within a <Carousel/);
    expect(() => render(<CarouselNext />)).toThrow(/within a <Carousel/);
    spy.mockRestore();
  });
});
