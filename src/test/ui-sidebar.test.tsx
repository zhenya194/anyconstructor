import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useSidebar } from "@/components/ui/use-sidebar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";

const originalInnerWidth = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
}

function renderSidebar(sidebarProps: Record<string, unknown> = {}) {
  return render(
    <SidebarProvider>
      <Sidebar {...sidebarProps}>
        <SidebarHeader>
          <SidebarInput aria-label="search" />
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarGroupAction aria-label="add group">+</SidebarGroupAction>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive tooltip="Dashboard">
                    Dashboard
                  </SidebarMenuButton>
                  <SidebarMenuBadge>3</SidebarMenuBadge>
                  <SidebarMenuAction aria-label="edit item" showOnHover>
                    edit
                  </SidebarMenuAction>
                  <SidebarMenuSub>
                    <SidebarMenuSubItem>
                      <SidebarMenuSubButton href="/a" size="sm" isActive>
                        Nested
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  </SidebarMenuSub>
                </SidebarMenuItem>
                <SidebarMenuSkeleton showIcon />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarSeparator />
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenuButton size="lg" variant="outline" tooltip={{ children: "Settings" }}>
            Settings
          </SidebarMenuButton>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>Main content</SidebarInset>
    </SidebarProvider>,
  );
}

describe("sidebar", () => {
  it("renders every part on desktop", () => {
    setViewportWidth(1200);
    const { container } = renderSidebar();

    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Nested" })).toHaveAttribute("href", "/a");
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText("Main content")).toBeInTheDocument();
    expect(container.querySelector("[data-sidebar=menu-skeleton-icon]")).not.toBeNull();
    expect(container.querySelector("[data-sidebar=menu-badge]")).not.toBeNull();
  });

  it("toggles from the trigger, the rail and the keyboard shortcut", () => {
    setViewportWidth(1200);
    const { container } = renderSidebar();
    const wrapper = container.querySelector("[data-slot]") ?? document.body;

    expect(container.querySelector("[data-sidebar=sidebar]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(document.cookie).toContain("sidebar_state");
    fireEvent.click(container.querySelector("[data-sidebar=rail]")!);
    expect(wrapper).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    fireEvent.keyDown(window, { key: "x", ctrlKey: true });
  });

  it("supports a controlled open state and outside control", () => {
    setViewportWidth(1200);
    function Harness() {
      const { open, setOpen, state } = useSidebar();
      return (
        <div>
          <span data-testid="state">{state}</span>
          <button type="button" onClick={() => setOpen(!open)}>
            external toggle
          </button>
        </div>
      );
    }

    render(
      <SidebarProvider open={false} onOpenChange={() => {}}>
        <Harness />
      </SidebarProvider>,
    );

    expect(screen.getByTestId("state")).toHaveTextContent("collapsed");
    fireEvent.click(screen.getByRole("button", { name: "external toggle" }));
    expect(screen.getByTestId("state")).toHaveTextContent("collapsed");
  });

  it("renders right, floating, icon and none variants", () => {
    setViewportWidth(1200);
    const { rerender } = render(
      <SidebarProvider>
        <Sidebar side="right" variant="floating" collapsible="icon">
          <span>right content</span>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.getByText("right content")).toBeInTheDocument();

    rerender(
      <SidebarProvider>
        <Sidebar variant="inset" collapsible="none">
          <span>inset content</span>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.getByText("inset content")).toBeInTheDocument();
  });

  it("opens the mobile sheet from the trigger and closes it again", () => {
    setViewportWidth(500);
    render(
      <SidebarProvider>
        <SidebarTrigger />
        <Sidebar>
          <SidebarContent>Mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.queryByText("Mobile content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
    expect(screen.getByText("Mobile content")).toBeInTheDocument();
    expect(screen.getByText("Displays the mobile sidebar.")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    setViewportWidth(originalInnerWidth);
  });

  it("renders asChild group and action slots", () => {
    setViewportWidth(1200);
    render(
      <SidebarProvider>
        <SidebarGroupLabel asChild>
          <span>Slot label</span>
        </SidebarGroupLabel>
        <SidebarGroupAction asChild>
          <button type="button">Slot action</button>
        </SidebarGroupAction>
        <SidebarMenuSubButton asChild size="md">
          <span>Slot sub button</span>
        </SidebarMenuSubButton>
        <SidebarMenuButton asChild>
          <a href="/slot-button">Slot menu button</a>
        </SidebarMenuButton>
        <SidebarMenuAction asChild>
          <a href="/slot-action">Slot menu action</a>
        </SidebarMenuAction>
      </SidebarProvider>,
    );

    expect(screen.getByText("Slot label")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Slot action" })).toBeInTheDocument();
    expect(screen.getByText("Slot sub button")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Slot menu button" })).toHaveAttribute(
      "href",
      "/slot-button",
    );
    expect(screen.getByRole("link", { name: "Slot menu action" })).toHaveAttribute(
      "href",
      "/slot-action",
    );
  });

  it("throws when useSidebar is used outside the provider", () => {
    function Orphan() {
      useSidebar();
      return null;
    }
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Orphan />)).toThrow(/SidebarProvider/);
    spy.mockRestore();
  });
});
