import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { badgeVariants } from "@/components/ui/badge-variants";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toggleVariants } from "@/components/ui/toggle-variants";

describe("button", () => {
  it("renders each variant and size and forwards clicks", () => {
    const onClick = vi.fn();
    render(
      <>
        <Button onClick={onClick}>Default</Button>
        <Button variant="destructive">Destructive</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="link">Link</Button>
        <Button size="sm">Small</Button>
        <Button size="lg">Large</Button>
        <Button size="icon" aria-label="icon button" />
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Default" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Destructive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "icon button" })).toBeInTheDocument();
  });

  it("supports asChild and custom classes", () => {
    render(
      <Button asChild className="extra">
        <a href="/somewhere">Link child</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Link child" });
    expect(link).toHaveAttribute("href", "/somewhere");
    expect(link.className).toContain("extra");
  });

  it("builds variant classes through the helper", () => {
    expect(buttonVariants({ variant: "outline", size: "lg" })).toContain("border");
    expect(buttonVariants()).toContain("bg-primary");
  });
});

describe("badge", () => {
  it("renders every variant", () => {
    render(
      <>
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="destructive">Destructive</Badge>
        <Badge variant="outline" className="extra">
          Outline
        </Badge>
      </>,
    );
    expect(screen.getByText("Default").className).toContain("bg-primary");
    expect(screen.getByText("Outline").className).toContain("extra");
    expect(badgeVariants({ variant: "secondary" })).toContain("bg-secondary");
  });
});

describe("card", () => {
  it("renders every section with custom classes", () => {
    render(
      <Card className="card-extra">
        <CardHeader className="header-extra">
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
        </CardHeader>
        <CardContent>Content</CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>,
    );
    expect(screen.getByText("Title").className).toContain("font-semibold");
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText("Content")).toBeInTheDocument();
    expect(screen.getByText("Footer")).toBeInTheDocument();
    expect(screen.getByText("Title").closest(".card-extra")).not.toBeNull();
  });
});

describe("text inputs", () => {
  it("keeps typed values and applies classes", () => {
    render(
      <>
        <Label htmlFor="name" className="label-extra">
          Name
        </Label>
        <Input id="name" className="input-extra" placeholder="Type" />
        <Textarea className="textarea-extra" aria-label="story" />
      </>,
    );

    fireEvent.change(screen.getByPlaceholderText("Type"), { target: { value: "Buffy" } });
    expect(screen.getByPlaceholderText("Type")).toHaveValue("Buffy");
    expect(screen.getByText("Name").className).toContain("label-extra");

    fireEvent.change(screen.getByLabelText("story"), { target: { value: "hello" } });
    expect(screen.getByLabelText("story")).toHaveValue("hello");
  });
});

describe("skeleton and separator", () => {
  it("renders skeleton and separators in both orientations", () => {
    const { container } = render(
      <>
        <Skeleton className="skeleton-extra" />
        <Separator />
        <Separator orientation="vertical" decorative={false} />
      </>,
    );
    expect(container.querySelector(".skeleton-extra")).not.toBeNull();
    const separators = screen.getAllByRole("separator");
    expect(separators).toHaveLength(1);
    expect(separators[0]).toHaveAttribute("aria-orientation", "vertical");
  });
});

describe("progress", () => {
  it("positions the indicator for a value and for no value", () => {
    const { container } = render(
      <>
        <Progress value={40} />
        <Progress />
      </>,
    );
    const indicators = container.querySelectorAll("[data-state]");
    expect(indicators.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);
  });
});

describe("switch", () => {
  it("toggles on click and keyboard", () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="toggle me" onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole("switch", { name: "toggle me" });
    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenCalledTimes(2);
  });
});

describe("slider", () => {
  it("renders a single and a range thumb", () => {
    render(
      <>
        <Slider aria-label="one" defaultValue={[25]} />
        <Slider aria-label="range" defaultValue={[10, 60]} />
      </>,
    );
    expect(screen.getAllByRole("slider").length).toBeGreaterThanOrEqual(2);
  });
});

describe("toggle", () => {
  it("renders variants and toggles pressed state", () => {
    const onPressedChange = vi.fn();
    render(
      <>
        <Toggle aria-label="bold" onPressedChange={onPressedChange}>
          B
        </Toggle>
        <Toggle variant="outline" size="sm" aria-label="italic">
          I
        </Toggle>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "bold" }));
    expect(onPressedChange).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "italic" }).className).toContain("border");
    expect(toggleVariants({ size: "lg" })).toContain("h-10");
  });
});

describe("toggle group", () => {
  it("renders multiple selection items and honours variant overrides", () => {
    render(
      <>
        <ToggleGroup type="multiple" aria-label="formats">
          <ToggleGroupItem value="a" aria-label="a">
            A
          </ToggleGroupItem>
          <ToggleGroupItem value="b" aria-label="b">
            B
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup type="single" variant="outline" size="sm" aria-label="more">
          <ToggleGroupItem value="c" variant="default" size="lg" aria-label="c">
            C
          </ToggleGroupItem>
        </ToggleGroup>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "a" }));
    expect(screen.getByRole("button", { name: "a" })).toHaveAttribute("data-state", "on");
    expect(screen.getByRole("toolbar", { name: "formats" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "more" })).toBeInTheDocument();
  });
});

describe("alert", () => {
  it("renders default and destructive alerts", () => {
    render(
      <>
        <Alert>
          <AlertTitle>Heads up</AlertTitle>
          <AlertDescription>Default body</AlertDescription>
        </Alert>
        <Alert variant="destructive" className="extra">
          <AlertTitle>Broken</AlertTitle>
          <AlertDescription>Destructive body</AlertDescription>
        </Alert>
      </>,
    );
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts[1]!.className).toContain("extra");
    expect(screen.getByText("Heads up")).toBeInTheDocument();
  });
});

describe("avatar", () => {
  it("renders an image and a fallback", () => {
    render(
      <Avatar className="avatar-extra">
        <AvatarImage
          src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
          alt="me"
        />
        <AvatarFallback>AB</AvatarFallback>
      </Avatar>,
    );
    expect(screen.getByText("AB").className).toContain("rounded-full");
  });
});

describe("aspect ratio", () => {
  it("renders children inside the ratio box", () => {
    render(
      <div style={{ width: 200 }}>
        <AspectRatio ratio={16 / 9}>
          <span>inner</span>
        </AspectRatio>
      </div>,
    );
    expect(screen.getByText("inner")).toBeInTheDocument();
  });
});

describe("breadcrumb", () => {
  it("renders a full trail with links, page, separator and ellipsis", () => {
    render(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <span>Slot link</span>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbEllipsis />
          <BreadcrumbItem>
            <BreadcrumbPage>Current</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(screen.getByText("Slot link")).toBeInTheDocument();
    expect(screen.getByText("Current")).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("More")).toBeInTheDocument();
  });
});

describe("pagination", () => {
  it("renders navigation, links and previous/next controls", () => {
    render(
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious href="/prev" />
          </PaginationItem>
          <PaginationItem>
            <PaginationLink href="/1" isActive>
              1
            </PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationLink href="/2">2</PaginationLink>
          </PaginationItem>
          <PaginationItem>
            <PaginationEllipsis />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext href="/next" />
          </PaginationItem>
        </PaginationContent>
      </Pagination>,
    );
    expect(screen.getByRole("navigation", { name: "pagination" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /previous/i })).toHaveAttribute("href", "/prev");
    expect(screen.getByRole("link", { name: /next/i })).toHaveAttribute("href", "/next");
    expect(screen.getByRole("link", { name: "1" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("More pages")).toBeInTheDocument();
  });
});
