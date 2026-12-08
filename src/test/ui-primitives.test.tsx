import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
} from "@/components/ui/select";

describe("dropdown menu primitives", () => {
  it("renders labels, items, indicators, shortcuts and submenus", async () => {
    render(
      <DropdownMenu open>
        <DropdownMenuTrigger>Open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel inset>Group label</DropdownMenuLabel>
          <DropdownMenuItem inset>Plain item</DropdownMenuItem>
          <DropdownMenuCheckboxItem checked>Checked item</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="a">
            <DropdownMenuRadioItem value="a">Radio item</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger inset>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Nested item</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(await screen.findByText("Group label")).toBeInTheDocument();
    expect(screen.getByText("Plain item")).toBeInTheDocument();
    expect(screen.getByText("Checked item")).toBeInTheDocument();
    expect(screen.getByText("Radio item")).toBeInTheDocument();
    expect(screen.getByText("⌘K")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
  });
});

describe("select primitives", () => {
  it("renders a label, items and a separator", async () => {
    render(
      <Select open value="a">
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Letters</SelectLabel>
          </SelectGroup>
          <SelectItem value="a">Alpha</SelectItem>
          <SelectSeparator />
          <SelectItem value="b">Beta</SelectItem>
        </SelectContent>
      </Select>,
    );

    expect(await screen.findByText("Letters")).toBeInTheDocument();
    expect(screen.getAllByText("Alpha").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Beta").length).toBeGreaterThan(0);
  });
});
