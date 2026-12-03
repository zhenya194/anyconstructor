import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LocaleProvider } from "@/lib/i18n";
import { newBlock, newInitBlock, type BlockType, type InitBlockType } from "@/lib/flow";
import { PreviewBlock } from "@/components/editor/PreviewBlock";

const BLOCK_TYPES: BlockType[] = [
  "message",
  "buttons",
  "poll",
  "quiz",
  "reaction",
  "ask",
  "set_variable",
  "pin_message",
  "delete_message",
  "http_request",
  "stars_invoice",
  "stars_refund",
  "goto",
  "delay",
  "fsm_set",
  "fsm_reset",
  "fsm_if",
  "fsm_listen",
  "reply_keyboard",
  "remove_keyboard",
  "select_menu",
  "admin_if",
  "db_insert",
  "db_get",
  "db_update",
  "db_delete",
  "embed",
  "set_role",
];

function preview(block: ReturnType<typeof newBlock> | ReturnType<typeof newInitBlock>) {
  return render(
    <LocaleProvider initialLocale="en">
      <PreviewBlock b={block} commandNames={{ cmd1: "start" }} />
    </LocaleProvider>,
  );
}

describe("PreviewBlock", () => {
  it("renders every flow block type", () => {
    for (const type of BLOCK_TYPES) {
      const { container, unmount } = preview(newBlock(type));
      expect(container.textContent, type).not.toBe("");
      unmount();
    }
  });

  it("renders every init block type", () => {
    for (const type of ["admin", "commands_menu", "db_init"] as InitBlockType[]) {
      const { container, unmount } = preview(newInitBlock(type));
      expect(container.textContent, type).not.toBe("");
      unmount();
    }
  });

  it("shows filled values and nested content instead of placeholders", () => {
    const message = { ...newBlock("message"), text: "Hello there" };
    expect(preview(message).getByText("Hello there")).toBeInTheDocument();

    const buttons = {
      id: "b1",
      type: "buttons" as const,
      text: "Pick one",
      buttons: [
        { label: "Open", kind: "url" as const, value: "https://example.com" },
        { label: "", kind: "callback" as const, value: "x" },
      ],
    };
    expect(preview(buttons).getByText("Open")).toBeInTheDocument();

    const poll = {
      id: "p1",
      type: "poll" as const,
      question: "Favorite?",
      options: ["Tea", ""],
    };
    expect(preview(poll).getByText("Tea")).toBeInTheDocument();

    const quiz = {
      id: "q1",
      type: "quiz" as const,
      question: "2 + 2?",
      options: ["4", "5"],
      correct: 0,
      explanation: "Four",
    };
    expect(preview(quiz).getByText("Four")).toBeInTheDocument();

    const admin = {
      id: "a1",
      type: "admin" as const,
      admins: [
        { userId: "42", permissions: ["stats" as const] },
        { userId: "", permissions: [] },
      ],
    };
    const adminRender = preview(admin);
    expect(adminRender.getByText("ID 42")).toBeInTheDocument();

    const menu = {
      id: "m1",
      type: "commands_menu" as const,
      all: false,
      commands: ["cmd1", "gone"],
    };
    expect(preview(menu).getByText("/start /gone")).toBeInTheDocument();

    const nested = {
      ...newInitBlock("admin"),
      admins: [{ userId: "7", permissions: [] }],
    };
    expect(preview(nested).container.textContent).toContain("ID 7");

    const db = {
      id: "d1",
      type: "db_init" as const,
      tables: [
        { name: "users", columns: [{ name: "id", type: "integer" as const }] },
        { name: "", columns: [] },
      ],
    };
    expect(preview(db).getByText("users")).toBeInTheDocument();

    const keyboard = {
      id: "k1",
      type: "reply_keyboard" as const,
      text: "",
      rows: [[], ["A"]],
      resize: true,
      oneTime: true,
      placeholder: "Type",
    };
    expect(preview(keyboard).getByText("Type")).toBeInTheDocument();
  });
});
