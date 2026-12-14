import React, { act } from "react";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";

// The real OTP input measures DOM nodes and loops under jsdom, so the wrapper
// is exercised against a light stub of the third-party component.
vi.mock("input-otp", async () => {
  const React = await import("react");
  return {
    OTPInputContext: React.createContext({
      slots: [{ char: "1", hasFakeCaret: true, isActive: true }],
    }),
    OTPInput: React.forwardRef(function OTPInputStub(
      {
        containerClassName,
        className,
        children,
      }: {
        containerClassName?: string;
        className?: string;
        children?: React.ReactNode;
      },
      ref: React.ForwardedRef<HTMLInputElement>,
    ) {
      return (
        <div data-container={containerClassName}>
          <input ref={ref} className={className} readOnly />
          {children}
        </div>
      );
    }),
  };
});

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useFormField } from "@/components/ui/form-context";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";

describe("tabs", () => {
  it("switches panels when a trigger is clicked", () => {
    render(
      <Tabs defaultValue="one">
        <TabsList className="list-extra">
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">First panel</TabsContent>
        <TabsContent value="two">Second panel</TabsContent>
      </Tabs>,
    );

    expect(screen.getByText("First panel")).toBeInTheDocument();
    expect(screen.getByRole("tablist").className).toContain("list-extra");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Two" }));
    expect(screen.getByText("Second panel")).toBeInTheDocument();
  });
});

describe("table", () => {
  it("renders header, body, footer and caption", () => {
    render(
      <Table className="table-extra">
        <TableCaption>People</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow data-state="selected">
            <TableCell>Ada</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );

    expect(screen.getByRole("table").className).toContain("table-extra");
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Ada" })).toBeInTheDocument();
    expect(screen.getByText("People")).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
  });
});

describe("radio group", () => {
  it("selects an item on click", () => {
    render(
      <RadioGroup defaultValue="a" aria-label="letters">
        <RadioGroupItem value="a" aria-label="alpha" />
        <RadioGroupItem value="b" aria-label="beta" />
      </RadioGroup>,
    );

    fireEvent.click(screen.getByRole("radio", { name: "beta" }));
    expect(screen.getByRole("radio", { name: "beta" })).toHaveAttribute("aria-checked", "true");
  });
});

describe("scroll area", () => {
  it("renders children and a horizontal bar", () => {
    render(
      <ScrollArea className="scroll-extra">
        <div>Scrollable content</div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>,
    );

    expect(screen.getByText("Scrollable content")).toBeInTheDocument();
  });
});

describe("resizable panels", () => {
  it("renders two panels and a handle with a grip", () => {
    const { container } = render(
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize={50}>
          <div>Left panel</div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={50}>
          <div>Right panel</div>
        </ResizablePanel>
      </ResizablePanelGroup>,
    );

    expect(screen.getByText("Left panel")).toBeInTheDocument();
    expect(screen.getByText("Right panel")).toBeInTheDocument();
    expect(container.querySelector(".lucide-grip-vertical")).not.toBeNull();
  });
});

describe("popover", () => {
  it("shows anchored content when open", () => {
    render(
      <Popover open>
        <PopoverAnchor>
          <span>anchor</span>
        </PopoverAnchor>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent className="content-extra">Popover body</PopoverContent>
      </Popover>,
    );

    expect(screen.getByText("Popover body")).toBeInTheDocument();
  });
});

describe("hover card", () => {
  it("shows content when open", () => {
    render(
      <HoverCard open>
        <HoverCardTrigger asChild>
          <a href="/profile">profile</a>
        </HoverCardTrigger>
        <HoverCardContent>Hover body</HoverCardContent>
      </HoverCard>,
    );

    expect(screen.getByText("Hover body")).toBeInTheDocument();
  });
});

describe("tooltip", () => {
  it("shows content when open", () => {
    render(
      <TooltipProvider>
        <Tooltip open>
          <TooltipTrigger asChild>
            <button type="button">trigger</button>
          </TooltipTrigger>
          <TooltipContent>Tooltip body</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );

    expect(screen.getByText("Tooltip body")).toBeInTheDocument();
  });
});

describe("collapsible", () => {
  it("reveals content when the trigger is clicked", () => {
    render(
      <Collapsible>
        <CollapsibleTrigger>Toggle</CollapsibleTrigger>
        <CollapsibleContent>Hidden content</CollapsibleContent>
      </Collapsible>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle" }));
    expect(screen.getByText("Hidden content")).toBeInTheDocument();
  });
});

describe("input otp", () => {
  it("renders slots, a fake caret and a separator", () => {
    const { container } = render(
      <InputOTP maxLength={4} aria-label="code" className="otp-extra">
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          <InputOTPSlot index={2} />
          <InputOTPSlot index={3} />
        </InputOTPGroup>
      </InputOTP>,
    );

    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(container.querySelector("input")).toHaveClass("otp-extra");
    expect(container.querySelector(".animate-caret-blink")).not.toBeNull();
  });
});

describe("form", () => {
  it("wires labels, descriptions and error messages to the field", () => {
    function Harness({ withError }: { withError: boolean }) {
      const form = useForm<{ email: string }>({ defaultValues: { email: "" } });
      React.useEffect(() => {
        if (withError) form.setError("email", { type: "manual", message: "Email is required" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      return (
        <Form {...form}>
          <form>
            <FormField
              control={form.control}
              name="email"
              render={() => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <input />
                  </FormControl>
                  <FormDescription>We never share it</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>
      );
    }

    const { unmount } = render(<Harness withError={false} />);
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByText("We never share it")).toBeInTheDocument();
    expect(screen.queryByText("Email is required")).toBeNull();
    unmount();

    render(<Harness withError />);
    expect(screen.getByText("Email is required")).toBeInTheDocument();
    expect(screen.getByText("Email").className).toContain("text-destructive");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("falls back to children in FormMessage and hides when empty", () => {
    function Harness() {
      const form = useForm({ defaultValues: { name: "", other: "" } });
      React.useEffect(() => {
        form.setError("other", { type: "manual" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <Form {...form}>
          <FormField
            control={form.control}
            name="name"
            render={() => (
              <FormItem>
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <input />
                </FormControl>
                <FormMessage>Fallback message</FormMessage>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="other"
            render={() => (
              <FormItem>
                <FormControl>
                  <input aria-label="other" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </Form>
      );
    }

    const { container } = render(<Harness />);
    expect(screen.getByText("Fallback message")).toBeInTheDocument();
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("throws when the hooks are used outside the providers", () => {
    function WithoutField() {
      const form = useForm({ defaultValues: { name: "" } });
      return (
        <Form {...form}>
          <Probe />
        </Form>
      );
    }

    function WithoutItem() {
      const form = useForm({ defaultValues: { name: "" } });
      return (
        <Form {...form}>
          <FormField control={form.control} name="name" render={() => <Probe />} />
        </Form>
      );
    }

    function Probe() {
      useFormField();
      return null;
    }

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<WithoutField />)).toThrow(/within <FormField>/);
    expect(() => render(<WithoutItem />)).toThrow(/within <FormItem>/);
    spy.mockRestore();
  });
});

describe("useIsMobile", () => {
  it("reports the viewport width through matchMedia changes", () => {
    const listeners: Array<() => void> = [];
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_: string, cb: () => void) => listeners.push(cb),
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 500 });
    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);

    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1200,
    });
    act(() => listeners.forEach((cb) => cb()));
    expect(result.current).toBe(false);

    unmount();
    window.matchMedia = originalMatchMedia;
  });
});
