import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerState = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  params: {} as Record<string, string>,
  navigate: vi.fn(),
  invalidate: vi.fn(),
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
      useRouteContext: () => routerState.context,
      useParams: () => routerState.params,
    }),
    createRootRouteWithContext: () => (options: Record<string, unknown>) => ({
      options,
      useRouteContext: () => routerState.context,
    }),
    Link,
    useNavigate: () => routerState.navigate,
    useRouter: () => ({ invalidate: routerState.invalidate }),
    Outlet: () => React.createElement("div", { "data-testid": "outlet" }),
    redirect: vi.fn((opts: unknown) => {
      const err = new Error("redirect");
      (err as Error & { redirect: unknown }).redirect = opts;
      throw err;
    }),
    rootRouteId: "root",
    HeadContent: () => React.createElement("meta", { name: "head" }),
    Scripts: () => null,
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  Toaster: () => null,
}));

vi.mock("@/components/MailButton", () => ({ MailButton: () => null }));

vi.mock("@/lib/auth", () => ({ getSessionUser: vi.fn() }));

vi.mock("@/lib/bots", () => ({ getInvite: vi.fn(), acceptInvite: vi.fn() }));

import * as auth from "@/lib/auth";
import * as bots from "@/lib/bots";
import { LegalPage } from "@/components/LegalPage";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { BlockBody } from "@/components/editor/BlockBody";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { newInitBlock, parseFlow } from "@/lib/flow";
import { Route as PrivacyRoute } from "@/routes/privacy";
import { Route as TermsRoute } from "@/routes/terms";
import { Route as RootRoute } from "@/routes/__root";
import { Route as AuthenticatedRoute } from "@/routes/_authenticated/route";
import { Route as InviteRoute } from "@/routes/_authenticated/invite.$token";

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider initialLocale="en">{ui}</LocaleProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  routerState.context = {};
  routerState.params = {};
});

describe("Legal pages", () => {
  it("renders the privacy document with numbered sections and bullets", () => {
    const { container } = wrap(<LegalPage document="privacy" signedIn />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(container.querySelectorAll("section").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0);
  });

  it("renders the terms document for anonymous visitors", () => {
    wrap(<LegalPage document="terms" signedIn={false} />);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("exposes head metadata and resolves the session in beforeLoad", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ id: "u1" } as never);
    const privacyHead = (
      PrivacyRoute as unknown as { options: { head: () => { meta: unknown[] } } }
    ).options.head();
    expect(privacyHead.meta.length).toBeGreaterThan(0);

    const termsHead = (
      TermsRoute as unknown as { options: { head: () => { meta: unknown[] } } }
    ).options.head();
    expect(termsHead.meta.length).toBeGreaterThan(0);

    routerState.context = { user: { id: "u1" } };
    const PrivacyComponent = PrivacyRoute.options.component as React.ComponentType;
    const privacyView = wrap(<PrivacyComponent />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Privacy Policy");
    privacyView.unmount();

    const TermsComponent = TermsRoute.options.component as React.ComponentType;
    const termsView = wrap(<TermsComponent />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Terms of Use");
    termsView.unmount();

    const beforeLoad = (
      PrivacyRoute as unknown as { options: { beforeLoad: () => Promise<{ user: unknown }> } }
    ).options.beforeLoad;
    await expect(beforeLoad()).resolves.toEqual({ user: { id: "u1" } });

    vi.mocked(auth.getSessionUser).mockRejectedValue(new Error("nope"));
    await expect(beforeLoad()).resolves.toEqual({ user: null });
  });
});

describe("ThemeToggle", () => {
  it("reflects the document theme and persists the toggle", () => {
    document.documentElement.classList.add("dark");
    wrap(<ThemeToggle />);
    const button = screen.getByRole("button", { name: en.theme.light });
    fireEvent.click(button);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("theme")).toBe("light");
    expect(screen.getByRole("button", { name: en.theme.dark })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: en.theme.dark }));
    expect(localStorage.getItem("theme")).toBe("dark");
    document.documentElement.classList.remove("dark");
  });

  it("survives a storage failure", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    wrap(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button"));
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("root route", () => {
  const options = (
    RootRoute as unknown as {
      options: {
        head: () => { meta: unknown[]; links: unknown[] };
        notFoundComponent: React.ComponentType;
        errorComponent: React.ComponentType<{ error: Error; reset: () => void }>;
        component: React.ComponentType;
        shellComponent: React.ComponentType<{ children: React.ReactNode }>;
      };
    }
  ).options;

  it("builds head metadata and links", () => {
    const head = options.head();
    expect(head.meta.length).toBeGreaterThan(0);
    expect(head.links.length).toBeGreaterThan(0);
  });

  it("renders localized not-found copy", () => {
    localStorage.setItem("locale", "ru");
    const { unmount } = render(<options.notFoundComponent />);
    expect(screen.getByText("Страница не найдена")).toBeInTheDocument();
    unmount();

    localStorage.setItem("locale", "de");
    const { unmount: unmount2 } = render(<options.notFoundComponent />);
    expect(screen.getByText("Seite nicht gefunden")).toBeInTheDocument();
    unmount2();

    localStorage.setItem("locale", "fr");
    const { unmount: unmount3 } = render(<options.notFoundComponent />);
    expect(screen.getByText("Page introuvable")).toBeInTheDocument();
    unmount3();

    localStorage.setItem("locale", "constructor");
    const { unmount: unmount4 } = render(<options.notFoundComponent />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    unmount4();

    localStorage.setItem("locale", "xx");
    render(<options.notFoundComponent />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
  });

  it("falls back to English when storage is unavailable", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<options.notFoundComponent />);
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("renders the error page and retries", () => {
    const reset = vi.fn();
    render(<options.errorComponent error={new Error("boom")} reset={reset} />);
    fireEvent.click(screen.getByRole("button"));
    expect(routerState.invalidate).toHaveBeenCalled();
    expect(reset).toHaveBeenCalled();
  });

  it("renders the root component with the router context", () => {
    const qc = new QueryClient();
    routerState.context = { queryClient: qc };
    const { container } = render(<options.component />);
    expect(container.querySelector('[data-testid="outlet"]')).not.toBeNull();
  });

  it("renders the html shell", () => {
    const markup = renderToStaticMarkup(
      <options.shellComponent>
        <span>inside</span>
      </options.shellComponent>,
    );
    expect(markup).toContain("inside");
    expect(markup).toContain("<html");
  });
});

describe("authenticated layout", () => {
  const options = (
    AuthenticatedRoute as unknown as {
      options: {
        beforeLoad: () => Promise<unknown>;
        component: React.ComponentType;
      };
    }
  ).options;

  it("redirects anonymous visitors", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue(null);
    await expect(options.beforeLoad()).rejects.toThrow("redirect");
  });

  it("passes the signed-in user through", async () => {
    vi.mocked(auth.getSessionUser).mockResolvedValue({ id: "u1", locale: "de" } as never);
    await expect(options.beforeLoad()).resolves.toEqual({ user: { id: "u1", locale: "de" } });
  });

  it("applies the user locale and renders the outlet", async () => {
    routerState.context = { user: { id: "u1", locale: "de" } };
    wrap(<options.component />);
    await waitFor(() => expect(document.documentElement.lang).toBe("de"));
    expect(screen.getByTestId("outlet")).toBeInTheDocument();
  });
});

describe("invite page", () => {
  const options = (
    InviteRoute as unknown as {
      options: { head: () => { meta: unknown[] }; component: React.ComponentType };
    }
  ).options;

  it("builds head metadata", () => {
    expect(options.head().meta.length).toBeGreaterThan(0);
  });

  it("shows the not-found card for an unknown token", async () => {
    routerState.context = { user: { email: "me@example.com" } };
    routerState.params = { token: "gone" };
    vi.mocked(bots.getInvite).mockRejectedValue(new Error("appError:inviteGone"));
    wrap(<options.component />);
    expect(await screen.findByText(en.collab.inviteNotFound)).toBeInTheDocument();
  });

  it("warns when the invite belongs to another account", async () => {
    routerState.context = { user: { email: "me@example.com" } };
    routerState.params = { token: "t1" };
    vi.mocked(bots.getInvite).mockResolvedValue({
      email: "other@example.com",
      botName: "Alpha",
      inviterName: "Ada",
    } as never);
    wrap(<options.component />);
    expect(await screen.findByText(en.collab.inviteWrongAccount)).toBeInTheDocument();
    expect(screen.getByText("other@example.com")).toBeInTheDocument();
  });

  it("joins the bot and navigates to the editor", async () => {
    routerState.context = { user: { email: "me@example.com" } };
    routerState.params = { token: "t1" };
    vi.mocked(bots.getInvite).mockResolvedValue({
      email: "ME@example.com",
      botName: "Alpha",
      inviterName: "Ada",
    } as never);
    vi.mocked(bots.acceptInvite).mockResolvedValue({ botId: "b7" } as never);
    wrap(<options.component />);

    fireEvent.click(await screen.findByRole("button", { name: en.collab.inviteJoin }));
    await waitFor(() => expect(bots.acceptInvite).toHaveBeenCalled());
    expect(routerState.navigate).toHaveBeenCalledWith({ to: "/bots/$id", params: { id: "b7" } });
  });

  it("reports a failed join and re-enables the button", async () => {
    routerState.context = { user: { email: "me@example.com" } };
    routerState.params = { token: "t1" };
    vi.mocked(bots.getInvite).mockResolvedValue({
      email: "me@example.com",
      botName: "Alpha",
      inviterName: "Ada",
    } as never);
    vi.mocked(bots.acceptInvite).mockRejectedValue(new Error("appError:inviteExpired"));
    wrap(<options.component />);

    const button = await screen.findByRole("button", { name: en.collab.inviteJoin });
    fireEvent.click(button);
    await waitFor(() => expect(bots.acceptInvite).toHaveBeenCalled());
    await waitFor(() => expect(button).not.toBeDisabled());
  });
});

describe("init block editors", () => {
  const flow = parseFlow({
    commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
  });

  function context(updateInit = vi.fn()): EditorContextValue {
    const noop = () => {};
    return {
      flow,
      bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
      updateBlock: noop,
      updateInit,
      addBlock: noop,
      onDropToGrid: noop,
      startBlockDrag: noop,
      dropTarget: null,
      selectedIds: new Set<string>(),
      remoteSelections: {},
      toggleSelect: noop,
      replaceSelection: noop,
      clearSelection: noop,
      copySelection: noop,
      pasteClipboard: noop,
      duplicateBlocks: noop,
      deleteSelection: noop,
      selectAll: noop,
    };
  }

  it("toggles commands-menu entries and opens add/remove controls", () => {
    const updateInit = vi.fn();
    const block = newInitBlock("commands_menu");
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(updateInit)}>
          <BlockBody cid={null} b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    for (const button of container.querySelectorAll("button")) {
      fireEvent.click(button);
    }
    expect(updateInit).toHaveBeenCalled();
    expect(container.textContent).toBeTruthy();
  });

  it("edits DB tables and columns of the db_init editor", () => {
    const updateInit = vi.fn();
    const block = newInitBlock("db_init");
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={context(updateInit)}>
          <BlockBody cid={null} b={block} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    const inputs = container.querySelectorAll("input");
    for (const input of inputs) fireEvent.change(input, { target: { value: "my_table" } });
    for (const button of container.querySelectorAll("button")) fireEvent.click(button);
    expect(updateInit).toHaveBeenCalled();
  });
});
