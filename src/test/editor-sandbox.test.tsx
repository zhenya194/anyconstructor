import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/secrets", () => ({
  testBotHttpRequest: vi.fn(),
}));

import { LocaleProvider } from "@/lib/i18n";
import { parseFlow } from "@/lib/flow";
import { EditorSandbox } from "@/components/editor/EditorSandbox";

const flow = parseFlow({
  init: [
    {
      id: "i1",
      type: "admin",
      admins: [
        { userId: "42", permissions: ["stats"] },
        { userId: "", permissions: [] },
      ],
    },
    {
      id: "i2",
      type: "commands_menu",
      all: false,
      commands: ["c1"],
    },
  ],
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [
        { id: "b1", type: "message", text: "Hello there" },
        { id: "b2", type: "set_variable", variable: "name", value: "Alex" },
        { id: "b3", type: "delay", seconds: 1 },
      ],
    },
    {
      id: "c2",
      trigger: "message",
      name: "ping",
      description: "",
      blocks: [{ id: "b4", type: "message", text: "pong" }],
    },
  ],
  layout: {
    c1: { c: 0, r: 0 },
    b1: { c: 0, r: 0 },
    b2: { c: 0, r: 1 },
    b3: { c: 0, r: 2 },
    c2: { c: 2, r: 0 },
    b4: { c: 0, r: 0 },
  },
});

function renderSandbox() {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorSandbox flow={flow} platform="telegram" botId="bot1" />
    </LocaleProvider>,
  );
}

describe("EditorSandbox", () => {
  it("renders the tester picker, command chips and send form", () => {
    const { container } = renderSandbox();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "ID 42" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "/start" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ping" })).toBeInTheDocument();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("runs a command and shows the simulated exchange", async () => {
    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    expect(await screen.findByText("Hello there")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: /restart|reset/i }));

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "ping" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getAllByText("ping").length).toBeGreaterThan(0));
  });

  it("toggles the state inspector", async () => {
    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "/start" }));
    await screen.findByText("Hello there");
    fireEvent.click(screen.getByRole("button", { name: /state/i }));
    await waitFor(() => expect(screen.getByText(/Alex/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /state/i }));
    expect(screen.queryByText(/Alex/)).not.toBeInTheDocument();
  });
});
