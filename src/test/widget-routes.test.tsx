import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerState = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  search: {} as Record<string, unknown>,
}));

vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  const Link = ({
    to,
    children,
    ...rest
  }: {
    to?: unknown;
    children?: React.ReactNode;
  } & Record<string, unknown>) =>
    React.createElement("a", { href: typeof to === "string" ? to : "#", ...rest }, children);

  return {
    createFileRoute: () => (options: Record<string, unknown>) => ({
      options,
      useRouteContext: () => ({}),
      useParams: () => routerState.params,
    }),
    Link,
    useSearch: () => routerState.search,
  };
});

vi.mock("@/lib/widget", () => ({
  getPublicWidget: vi.fn(),
  getWidgetPreview: vi.fn(),
}));

import * as widgetApi from "@/lib/widget";
import { LocaleProvider } from "@/lib/i18n";
import { widgetCopy } from "@/lib/i18n/widget-copy";
import { parseFlow } from "@/lib/flow";
import { Route as EmbedRoute } from "@/routes/embed.$id";
import { Route as PreviewRoute } from "@/routes/preview.$id";
import type { WidgetBot } from "@/lib/widget";

const bot: WidgetBot = {
  id: "b1",
  name: "Helper",
  platform: "telegram",
  flow: parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [{ id: "m1", type: "message", text: "Hi from widget" }],
      },
    ],
  }),
};

function renderPage(component: React.ComponentType | undefined, locale: "en" | "ru" = "en") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Component = component;
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale={locale}>{Component ? <Component /> : null}</LocaleProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  routerState.params = { id: "b1" };
  routerState.search = {};
});

describe("public embed page", () => {
  it("loads the bot, runs the flow and shows the badge", async () => {
    vi.mocked(widgetApi.getPublicWidget).mockResolvedValue(bot);
    renderPage(EmbedRoute.options.component);

    expect(screen.getByText(widgetCopy("en").loading)).toBeInTheDocument();
    expect(await screen.findByText("Helper")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: widgetCopy("en").badge })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(await screen.findByText("Hi from widget")).toBeInTheDocument();
    expect(widgetApi.getPublicWidget).toHaveBeenCalledWith({ data: { id: "b1" } });
  });

  it("uses the locale query parameter for the widget badge", async () => {
    routerState.search = { locale: "ru" };
    vi.mocked(widgetApi.getPublicWidget).mockResolvedValue(bot);
    renderPage(EmbedRoute.options.component, "en");

    expect(await screen.findByText("Helper")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: widgetCopy("ru").badge })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(widgetCopy("ru").placeholder)).toBeInTheDocument();
  });

  it("falls back to auto locale when the query locale is unsupported", async () => {
    routerState.search = { locale: "xx" };
    vi.mocked(widgetApi.getPublicWidget).mockResolvedValue(bot);
    renderPage(EmbedRoute.options.component, "en");

    expect(await screen.findByText("Helper")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: widgetCopy("en").badge })).toBeInTheDocument();
  });

  it("shows the not-found state for a missing or failed bot", async () => {
    vi.mocked(widgetApi.getPublicWidget).mockResolvedValueOnce(null);
    const first = renderPage(EmbedRoute.options.component);
    expect(await screen.findByText(widgetCopy("en").notFoundTitle)).toBeInTheDocument();
    first.unmount();

    vi.mocked(widgetApi.getPublicWidget).mockRejectedValueOnce(new Error("offline"));
    renderPage(EmbedRoute.options.component);
    expect(await screen.findByText(widgetCopy("en").notFoundTitle)).toBeInTheDocument();
  });
});

describe("preview page", () => {
  it("opens the chat for a project owner or collaborator", async () => {
    vi.mocked(widgetApi.getWidgetPreview).mockResolvedValue(bot);
    renderPage(PreviewRoute.options.component);

    expect(screen.getByText(widgetCopy("en").loading)).toBeInTheDocument();
    expect(await screen.findByText(widgetCopy("en").previewTitle("Helper"))).toBeInTheDocument();
    expect(screen.getByText("Helper")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: widgetCopy("en").badge })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(await screen.findByText("Hi from widget")).toBeInTheDocument();
    expect(widgetApi.getWidgetPreview).toHaveBeenCalledWith({ data: { id: "b1" } });
  });

  it("shows a localized no-access screen for outsiders and guests", async () => {
    vi.mocked(widgetApi.getWidgetPreview).mockResolvedValue(null);
    renderPage(PreviewRoute.options.component, "ru");

    expect(screen.getByText(widgetCopy("ru").loading)).toBeInTheDocument();
    expect(await screen.findByText(widgetCopy("ru").noAccessTitle)).toBeInTheDocument();
    expect(screen.getByText(widgetCopy("ru").noAccessBody)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: widgetCopy("ru").backHome })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.queryByRole("button", { name: "/start" })).not.toBeInTheDocument();
  });

  it("treats a failed preview request as no access", async () => {
    vi.mocked(widgetApi.getWidgetPreview).mockRejectedValue(new Error("unauthorized"));
    renderPage(PreviewRoute.options.component);

    expect(await screen.findByText(widgetCopy("en").noAccessTitle)).toBeInTheDocument();
  });
});
