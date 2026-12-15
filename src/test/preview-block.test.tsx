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

    const insert = {
      id: "i1",
      type: "db_insert" as const,
      table: "users",
      values: [
        { column: "name", value: "Ada" },
        { column: "", value: "skipped" },
      ],
    };
    const insertRender = preview(insert);
    expect(insertRender.getByText(/name=Ada/)).toBeInTheDocument();
    expect(insertRender.container.textContent).not.toContain("skipped");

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

  it("renders empty and nested variants", () => {
    const blocks: Record<string, unknown>[] = [
      { id: "1", type: "admin", admins: [{ userId: "", permissions: [] }] },
      {
        id: "2",
        type: "admin_if",
        permission: "stats",
        blocks: [{ id: "n1", type: "message", text: "Nested" }],
      },
      { id: "3", type: "fsm_set", step: "" },
      { id: "4", type: "fsm_if", step: "", blocks: [] },
      { id: "5", type: "fsm_listen", step: "", variable: "reply", blocks: [] },
      { id: "6", type: "commands_menu", all: true, commands: [] },
      { id: "7", type: "commands_menu", all: false, commands: [] },
      { id: "8", type: "select_menu", text: "Pick", placeholder: "", options: [], variable: "v" },
      { id: "9", type: "poll", question: "", options: ["", "X"] },
      { id: "10", type: "quiz", question: "", options: [""], correct: 0, explanation: "" },
      { id: "11", type: "reaction", emoji: "👍", big: true },
      { id: "12", type: "ask", text: "", variable: "" },
      { id: "13", type: "set_variable", variable: "", value: "" },
      { id: "14", type: "http_request", method: "POST", url: "", variable: "" },
      { id: "15", type: "goto", command: "" },
      { id: "16", type: "db_init", tables: [] },
      { id: "17", type: "db_insert", table: "", values: [{ column: "", value: "" }] },
      {
        id: "18",
        type: "db_get",
        table: "",
        column: "",
        variable: "",
        conditions: [{ column: "", value: "" }],
      },
      {
        id: "19",
        type: "db_update",
        table: "",
        values: [{ column: "", value: "" }],
        conditions: [{ column: "", value: "" }],
      },
      { id: "20", type: "db_delete", table: "", conditions: [] },
      {
        id: "21",
        type: "db_delete",
        table: "t",
        conditions: [{ column: "id", value: "" }],
      },
      {
        id: "22",
        type: "db_get",
        table: "t",
        column: "c",
        variable: "v",
        conditions: [{ column: "id", value: "1" }],
      },
      { id: "24", type: "embed", title: "", description: "", color: "" },
      { id: "25", type: "embed", title: "", description: "Body", color: "#fff" },
      { id: "26", type: "set_role", action: "remove", roleId: "" },
      { id: "27", type: "buttons", text: "", buttons: [] },
      { id: "28", type: "remove_keyboard", text: "Hide" },
      { id: "29", type: "delete_message", target: "user" },
      { id: "30", type: "reaction", emoji: "🎉", big: false },
    ];

    for (const block of blocks) {
      const { container, unmount } = preview(block as never);
      expect(container.textContent, String(block["type"])).not.toBe("");
      unmount();
    }
  });
});

describe("PreviewBlock nested variants", () => {
  it("renders nested containers, variables and db conditions", () => {
    const fsmIf = {
      id: "f1",
      type: "fsm_if" as const,
      step: "waiting",
      blocks: [{ id: "f2", type: "message" as const, text: "Inside" }],
    };
    expect(preview(fsmIf).getByText("Inside")).toBeInTheDocument();

    const listen = {
      id: "l1",
      type: "fsm_listen" as const,
      step: "await",
      variable: "answer",
      blocks: [{ id: "l2", type: "message" as const, text: "Heard" }],
    };
    const listenRender = preview(listen);
    expect(listenRender.getByText("Heard")).toBeInTheDocument();
    expect(listenRender.getByText(/answer/)).toBeInTheDocument();

    const update = {
      id: "u1",
      type: "db_update" as const,
      table: "users",
      values: [{ column: "score", value: "10" }],
      conditions: [{ column: "id", value: "1" }],
    };
    expect(preview(update).container.textContent).toContain("id=1");
  });

  it("covers preview branch variants for schedules, media and fallback values", () => {
    const blocks: unknown[] = [
      { ...newBlock("message"), schedule: { kind: "daily", time: "09:00" } },
      { ...newBlock("message"), schedule: { kind: "weekly", weekday: 99, time: "09:00" } },
      { ...newBlock("message"), schedule: { kind: "interval", everyMinutes: 10 } },
      {
        ...newBlock("message"),
        recipients: "all",
        broadcastTable: "",
        broadcastColumn: "",
      },
      {
        ...newBlock("message"),
        media: { kind: "photo", source: "url", url: "", fileId: "", file: "", name: "" },
      },
      {
        ...newBlock("message"),
        media: { kind: "photo", source: "file", url: "", fileId: "", file: "m1", name: "" },
      },
      {
        ...newBlock("message"),
        media: { kind: "photo", source: "file", url: "", fileId: "", file: "m1", name: "a.png" },
      },
      { ...newBlock("admin_if"), permission: undefined, blocks: [] },
      { ...newBlock("ask"), variable: "" },
      { ...newBlock("ask"), variable: "answer" },
      {
        ...newBlock("edit_message"),
        media: { kind: "photo", source: "url", url: "https://x", fileId: "", file: "", name: "" },
      },
      { ...newBlock("http_request"), variable: "" },
      { ...newBlock("http_request"), variable: "resp" },
      { ...newBlock("reply_keyboard"), text: "", rows: [[""]] },
      { ...newBlock("reply_keyboard"), text: "Keys", rows: [["A"]] },
      {
        ...newBlock("db_insert"),
        values: [{ column: "name", value: "" }],
      },
      {
        ...newBlock("db_get"),
        column: "name",
        variable: "v",
        conditions: [{ column: "id", value: "" }],
      },
      {
        ...newBlock("db_update"),
        values: [{ column: "name", value: "" }],
        conditions: [{ column: "id", value: "" }],
      },
      {
        ...newBlock("db_delete"),
        conditions: [{ column: "id", value: "" }],
      },
      { ...newBlock("embed"), title: "Title", description: "", color: "" },
    ];
    for (const block of blocks) {
      const { container, unmount } = preview(block as never);
      expect(container.textContent).not.toBe("");
      unmount();
    }
  });
});
