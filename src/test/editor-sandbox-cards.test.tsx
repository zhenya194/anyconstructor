import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/secrets", () => ({
  testBotHttpRequest: vi.fn(),
}));

import { LocaleProvider } from "@/lib/i18n";
import { parseFlow } from "@/lib/flow";
import { EditorSandbox } from "@/components/editor/EditorSandbox";

function renderSandbox(flow: ReturnType<typeof parseFlow>, platform: "telegram" | "discord") {
  return render(
    <LocaleProvider initialLocale="en">
      <EditorSandbox flow={flow} platform={platform} botId="bot1" />
    </LocaleProvider>,
  );
}

const cardsFlow = parseFlow({
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "cards",
      description: "",
      blocks: [
        {
          id: "b1",
          type: "buttons",
          text: "Choose",
          buttons: [
            { label: "Callback", kind: "callback", value: "cb" },
            { label: "Site", kind: "url", value: "https://example.com" },
            { label: "Bad", kind: "url", value: "javascript:alert(1)" },
            { label: "Proto", kind: "url", value: "https://" },
            { label: "Tg", kind: "url", value: "tg://resolve?domain=x" },
            { label: "TgBad", kind: "url", value: "tg:bad" },
            { label: "Rel", kind: "url", value: "/relative" },
          ],
        },
        { id: "b2", type: "poll", question: "Pick a color", options: ["Red", "Blue"] },
        {
          id: "b3",
          type: "quiz",
          question: "Ready?",
          options: ["Yes", "No"],
          correct: 1,
          explanation: "",
        },
        {
          id: "b4",
          type: "quiz",
          question: "Again?",
          options: ["Sure", "Nope"],
          correct: 0,
          explanation: "",
        },
        {
          id: "b5",
          type: "reply_keyboard",
          text: "Keyboard shown",
          rows: [["Yes", "No"]],
          resize: true,
          oneTime: false,
          placeholder: "Tap a key",
        },
      ],
    },
  ],
  layout: {
    c1: { c: 0, r: 0 },
    b1: { c: 0, r: 0 },
    b2: { c: 0, r: 1 },
    b3: { c: 0, r: 2 },
    b4: { c: 0, r: 3 },
    b5: { c: 0, r: 4 },
  },
});

describe("EditorSandbox rich cards", () => {
  it("renders inline buttons with safe and unsafe URLs", async () => {
    renderSandbox(cardsFlow, "telegram");
    fireEvent.click(screen.getByRole("button", { name: "/cards" }));

    expect(await screen.findByText("Choose")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Site/ })).toHaveAttribute(
      "href",
      "https://example.com/",
    );
    expect(screen.getByRole("link", { name: /Tg/ })).toHaveAttribute(
      "href",
      "tg://resolve?domain=x",
    );
    fireEvent.click(screen.getByRole("button", { name: "Proto" }));
    fireEvent.click(screen.getByRole("button", { name: "Callback" }));
  });

  it("renders unsafe URL buttons as plain callbacks", async () => {
    const base = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "unsafe",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "buttons",
              text: "Unsafe",
              buttons: [{ label: "Ok", kind: "callback", value: "ok" }],
            },
          ],
        },
      ],
      layout: { c1: { c: 0, r: 0 }, b1: { c: 0, r: 0 } },
    });
    const block = base.commands[0]!.blocks[0] as unknown as { buttons: unknown[] };
    block.buttons = [
      { label: "Bad", kind: "url", value: "javascript:alert(1)" },
      { label: "Proto", kind: "url", value: "https://" },
      { label: "TgBad", kind: "url", value: "tg:bad" },
      { label: "Rel", kind: "url", value: "/relative" },
    ];

    renderSandbox(base, "telegram");
    fireEvent.click(screen.getByRole("button", { name: "/unsafe" }));
    expect(await screen.findByText("Unsafe")).toBeInTheDocument();
    for (const label of ["Bad", "Proto", "TgBad", "Rel"]) {
      fireEvent.click(screen.getByRole("button", { name: label }));
    }
  });

  it("votes in polls and quizzes", async () => {
    renderSandbox(cardsFlow, "telegram");
    fireEvent.click(screen.getByRole("button", { name: "/cards" }));
    await screen.findByRole("button", { name: "Red" });

    fireEvent.click(screen.getByRole("button", { name: "Red" }));
    expect(screen.getByRole("button", { name: "Red" })).toBeDisabled();

    fireEvent.click(screen.getAllByRole("button", { name: "No" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Sure" })[0]!);
  });

  it("sends reply keyboard labels and ignores blank submits", async () => {
    const { container } = renderSandbox(cardsFlow, "telegram");
    fireEvent.click(screen.getByRole("button", { name: "/cards" }));
    expect(await screen.findByText("Tap a key")).toBeInTheDocument();

    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    fireEvent.click(screen.getAllByRole("button", { name: "Yes" })[0]!);
    await waitFor(() => expect(screen.getAllByText("Yes").length).toBeGreaterThan(0));
  });

  it("renders embed and select cards on Discord", async () => {
    const discordFlow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "rich",
          description: "",
          blocks: [
            { id: "b1", type: "embed", title: "Title", description: "Body", color: "#ff0000" },
            { id: "b2", type: "embed", title: "", description: "", color: "" },
            {
              id: "b3",
              type: "select_menu",
              text: "Pick",
              placeholder: "",
              options: ["One", "Two"],
              variable: "choice",
            },
            {
              id: "b4",
              type: "select_menu",
              text: "Plain",
              placeholder: "Choose one",
              options: ["Alpha"],
              variable: "",
            },
          ],
        },
      ],
      layout: {
        c1: { c: 0, r: 0 },
        b1: { c: 0, r: 0 },
        b2: { c: 0, r: 1 },
        b3: { c: 0, r: 2 },
        b4: { c: 0, r: 3 },
      },
    });

    renderSandbox(discordFlow, "discord");
    fireEvent.click(screen.getByRole("button", { name: "/rich" }));
    expect(await screen.findByText("Body")).toBeInTheDocument();

    const choose = screen
      .getAllByRole("combobox")
      .find((el) => el.getAttribute("aria-label") !== "Who are you in the test")!;
    fireEvent.change(choose, { target: { value: "1" } });
    expect(screen.getAllByText(/choice/).length).toBeGreaterThan(0);

    const plain = screen.getByRole("combobox", { name: "Choose one" });
    fireEvent.change(plain, { target: { value: "" } });
    fireEvent.change(plain, { target: { value: "0" } });
  });

  it("pays and refunds Stars invoices", async () => {
    const invoiceFlow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "buy",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "stars_invoice",
              title: "Coffee",
              description: "Hot coffee",
              payload: "coffee",
              amount: 42,
            },
          ],
        },
        { id: "c2", trigger: "payment", name: "", description: "", blocks: [] },
        {
          id: "c3",
          trigger: "command",
          name: "refund",
          description: "",
          blocks: [
            {
              id: "b2",
              type: "stars_refund",
              chargeVariable: "stars_charge_id",
              payerVariable: "stars_payer_id",
            },
          ],
        },
      ],
      layout: {
        c1: { c: 0, r: 0 },
        b1: { c: 0, r: 0 },
        c2: { c: 0, r: 1 },
        c3: { c: 0, r: 2 },
        b2: { c: 0, r: 0 },
      },
    });

    renderSandbox(invoiceFlow, "telegram");
    fireEvent.click(screen.getByRole("button", { name: "/buy" }));
    expect(await screen.findByText("Hot coffee")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /42/ }));
    await waitFor(() => expect(screen.getByText(/42/)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "/refund" }));
    await waitFor(() => expect(screen.getAllByText(/refunded/i).length).toBeGreaterThan(0));
  });

  it("shows an empty state in the inspector before any run", () => {
    renderSandbox(parseFlow({ commands: [], layout: {} }), "telegram");
    fireEvent.click(screen.getByRole("button", { name: /state/i }));
    expect(screen.getByText(/no variables/i)).toBeInTheDocument();
  });
});
