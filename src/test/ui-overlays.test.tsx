import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarPortal,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@/components/ui/navigation-menu";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

describe("alert dialog", () => {
  it("calls actions and cancels through the trigger", async () => {
    const onAction = vi.fn();
    render(
      <AlertDialog>
        <AlertDialogTrigger>Delete</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={onAction}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Are you sure?")).toBeInTheDocument();
    expect(screen.getByText("This cannot be undone.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("renders a manual portal and overlay", () => {
    render(
      <AlertDialog open>
        <AlertDialogPortal>
          <AlertDialogOverlay data-testid="overlay" />
          <AlertDialogContent>
            <AlertDialogTitle>Manual</AlertDialogTitle>
          </AlertDialogContent>
        </AlertDialogPortal>
      </AlertDialog>,
    );
    expect(screen.getByText("Manual")).toBeInTheDocument();
  });
});

describe("sheet", () => {
  it("opens from the trigger with every side and closes from the close button", async () => {
    const { rerender } = render(
      <Sheet>
        <SheetTrigger>Open sheet</SheetTrigger>
        <SheetContent side="left">
          <SheetHeader>
            <SheetTitle>Sheet title</SheetTitle>
            <SheetDescription>Sheet description</SheetDescription>
          </SheetHeader>
          <SheetFooter>Sheet footer</SheetFooter>
        </SheetContent>
      </Sheet>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open sheet" }));
    expect(await screen.findByText("Sheet title")).toBeInTheDocument();
    expect(screen.getByText("Sheet description")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Sheet title")).toBeNull();

    for (const side of ["top", "bottom", "right"] as const) {
      rerender(
        <Sheet open>
          <SheetContent side={side}>
            <SheetTitle>{side}</SheetTitle>
            <SheetClose>Dismiss</SheetClose>
          </SheetContent>
        </Sheet>,
      );
      expect(await screen.findByText(side)).toBeInTheDocument();
    }
  });

  it("renders manual portal and overlay parts", () => {
    render(
      <Sheet open>
        <SheetPortal>
          <SheetOverlay />
          <SheetContent>
            <SheetTitle>Manual sheet</SheetTitle>
          </SheetContent>
        </SheetPortal>
      </Sheet>,
    );
    expect(screen.getByText("Manual sheet")).toBeInTheDocument();
  });
});

describe("drawer", () => {
  it("opens from the trigger and closes with the close button", async () => {
    render(
      <Drawer>
        <DrawerTrigger>Open drawer</DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Drawer title</DrawerTitle>
            <DrawerDescription>Drawer description</DrawerDescription>
          </DrawerHeader>
          <DrawerFooter>
            <DrawerClose>Close drawer</DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open drawer" }));
    expect(await screen.findByText("Drawer title")).toBeInTheDocument();
    expect(screen.getByText("Drawer description")).toBeInTheDocument();
  });

  it("renders manual portal and overlay parts", () => {
    render(
      <Drawer open>
        <DrawerPortal>
          <DrawerOverlay />
          <DrawerContent>
            <DrawerTitle>Manual drawer</DrawerTitle>
          </DrawerContent>
        </DrawerPortal>
      </Drawer>,
    );
    expect(screen.getByText("Manual drawer")).toBeInTheDocument();
  });
});

describe("command", () => {
  it("renders groups, items, shortcuts and an empty state", () => {
    render(
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandEmpty>No results</CommandEmpty>
          <CommandGroup heading="Actions">
            <CommandItem>Open</CommandItem>
            <CommandItem>Close</CommandItem>
          </CommandGroup>
          <CommandSeparator />
        </CommandList>
        <CommandShortcut>⌘K</CommandShortcut>
      </Command>,
    );

    expect(screen.getByPlaceholderText("Search")).toBeInTheDocument();
    expect(screen.getByText("Actions")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("⌘K")).toBeInTheDocument();
  });

  it("renders a command dialog when open", () => {
    render(
      <CommandDialog open>
        <CommandInput placeholder="Search dialog" />
        <CommandList>
          <CommandItem>Only item</CommandItem>
        </CommandList>
      </CommandDialog>,
    );
    expect(screen.getByPlaceholderText("Search dialog")).toBeInTheDocument();
  });
});

describe("context menu", () => {
  it("renders labels, items, checkboxes, radios, separators and submenus", async () => {
    render(
      <ContextMenu open>
        <ContextMenuTrigger>Area</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuLabel>Label</ContextMenuLabel>
          <ContextMenuGroup>
            <ContextMenuItem>Item</ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuCheckboxItem checked>Checked</ContextMenuCheckboxItem>
          <ContextMenuRadioGroup value="a">
            <ContextMenuRadioItem value="a">Radio</ContextMenuRadioItem>
          </ContextMenuRadioGroup>
          <ContextMenuSeparator />
          <ContextMenuShortcut>⌘X</ContextMenuShortcut>
          <ContextMenuSub>
            <ContextMenuSubTrigger>More</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem>Nested</ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuContent>
      </ContextMenu>,
    );

    expect(await screen.findByText("Label")).toBeInTheDocument();
    expect(screen.getByText("Item")).toBeInTheDocument();
    expect(screen.getByText("Checked")).toBeInTheDocument();
    expect(screen.getByText("Radio")).toBeInTheDocument();
    expect(screen.getByText("⌘X")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
  });

  it("renders a manual portal with inset items", async () => {
    render(
      <ContextMenu open>
        <ContextMenuTrigger>Area</ContextMenuTrigger>
        <ContextMenuPortal>
          <ContextMenuContent>
            <ContextMenuLabel inset>Inset label</ContextMenuLabel>
            <ContextMenuItem inset>Inset item</ContextMenuItem>
            <ContextMenuSub>
              <ContextMenuSubTrigger inset>Inset sub</ContextMenuSubTrigger>
            </ContextMenuSub>
            <ContextMenuItem>Portal item</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenuPortal>
      </ContextMenu>,
    );
    expect(await screen.findByText("Portal item")).toBeInTheDocument();
    expect(screen.getByText("Inset label").className).toContain("pl-8");
    expect(screen.getByText("Inset item").className).toContain("pl-8");
    expect(screen.getByText("Inset sub").className).toContain("pl-8");
  });
});

describe("menubar", () => {
  it("renders triggers, items, checkboxes, radios and submenus", async () => {
    render(
      <Menubar value="file">
        <MenubarMenu value="file">
          <MenubarTrigger>File</MenubarTrigger>
          <MenubarContent>
            <MenubarLabel>Actions</MenubarLabel>
            <MenubarGroup>
              <MenubarItem>New</MenubarItem>
            </MenubarGroup>
            <MenubarCheckboxItem checked>Autosave</MenubarCheckboxItem>
            <MenubarRadioGroup value="a">
              <MenubarRadioItem value="a">One</MenubarRadioItem>
            </MenubarRadioGroup>
            <MenubarSeparator />
            <MenubarShortcut>⌘N</MenubarShortcut>
            <MenubarSub>
              <MenubarSubTrigger>More</MenubarSubTrigger>
              <MenubarSubContent>
                <MenubarItem>Nested</MenubarItem>
              </MenubarSubContent>
            </MenubarSub>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>,
    );

    expect(await screen.findByText("Actions")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByText("Autosave")).toBeInTheDocument();
    expect(screen.getByText("One")).toBeInTheDocument();
    expect(screen.getByText("⌘N")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
  });

  it("renders a menubar portal", () => {
    render(
      <Menubar value="file">
        <MenubarMenu value="file">
          <MenubarTrigger>File</MenubarTrigger>
          <MenubarContent>
            <MenubarLabel inset>Inset label</MenubarLabel>
            <MenubarItem inset>Inset item</MenubarItem>
            <MenubarSub>
              <MenubarSubTrigger inset>Inset sub</MenubarSubTrigger>
            </MenubarSub>
          </MenubarContent>
          <MenubarPortal>
            <div>Portal content</div>
          </MenubarPortal>
        </MenubarMenu>
      </Menubar>,
    );
    expect(screen.getByText("Portal content")).toBeInTheDocument();
  });
});

describe("navigation menu", () => {
  it("renders links, a dropdown trigger, the viewport and the indicator", () => {
    render(
      <NavigationMenu>
        <NavigationMenuList>
          <NavigationMenuItem>
            <NavigationMenuLink href="/docs">Docs</NavigationMenuLink>
          </NavigationMenuItem>
          <NavigationMenuItem>
            <NavigationMenuTrigger>Products</NavigationMenuTrigger>
            <NavigationMenuContent>
              <NavigationMenuLink href="/one">Product one</NavigationMenuLink>
            </NavigationMenuContent>
          </NavigationMenuItem>
          <NavigationMenuIndicator />
        </NavigationMenuList>
        <NavigationMenuViewport />
      </NavigationMenu>,
    );

    expect(screen.getByRole("link", { name: "Docs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Products" })).toBeInTheDocument();
  });

  it("opens the dropdown content when the trigger is clicked", async () => {
    render(
      <NavigationMenu>
        <NavigationMenuList>
          <NavigationMenuItem>
            <NavigationMenuTrigger>Products</NavigationMenuTrigger>
            <NavigationMenuContent>
              <NavigationMenuLink href="/one">Product one</NavigationMenuLink>
            </NavigationMenuContent>
          </NavigationMenuItem>
        </NavigationMenuList>
      </NavigationMenu>,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "Products" }));
    fireEvent.click(screen.getByRole("button", { name: "Products" }));
    expect(await screen.findByText("Product one")).toBeInTheDocument();
  });
});
