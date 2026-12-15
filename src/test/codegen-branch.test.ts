import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import type { Block, CommandBlock, Flow, InitBlock, MediaAttachment } from "@/lib/flow";

const media = (
  source: MediaAttachment["source"],
  kind: MediaAttachment["kind"] = "photo",
): MediaAttachment => ({
  kind,
  source,
  url: source === "url" ? "https://example.test/a.png" : "",
  fileId: source === "file_id" ? "file-123" : "",
  file: source === "file" ? "asset-1" : "",
  name: "a.png",
});

const cmd = (
  name: string,
  blocks: Block[],
  trigger: CommandBlock["trigger"] = "command",
): CommandBlock => ({
  id: `id-${name}`,
  trigger,
  name,
  description: "",
  blocks,
});

const richBlocks = (): Block[] => {
  const dbPair = [{ column: "name", value: "x" }];
  return [
    { id: "m0", type: "message", text: "plain" },
    { id: "m1", type: "message", text: "url", media: media("url") },
    { id: "m2", type: "message", text: "", media: media("file_id") },
    { id: "m3", type: "message", text: "file", media: media("file") },
    { id: "m4", type: "message", text: "broadcast", recipients: "all", broadcastTable: "users" },
    { id: "m5", type: "message", text: "broadcast2", recipients: "all" },
    { id: "m6", type: "message", text: "daily", schedule: { kind: "daily", time: "09:00" } },
    {
      id: "m7",
      type: "message",
      text: "weekly",
      schedule: { kind: "weekly", weekday: 2, time: "10:00" },
    },
    {
      id: "m8",
      type: "message",
      text: "interval",
      schedule: { kind: "interval", everyMinutes: 15 },
    },
    { id: "m9", type: "message", text: "secret {secret:TOKEN}" },
    { id: "b0", type: "buttons", text: "no buttons", buttons: [] },
    {
      id: "b1",
      type: "buttons",
      text: "buttons",
      buttons: [
        { label: "Go", kind: "callback", value: "go" },
        { label: "Open", kind: "url", value: "https://example.test" },
      ],
    },
    { id: "p0", type: "poll", question: "", options: [] },
    { id: "q0", type: "quiz", question: "Q", options: ["A", "B"], correct: 1, explanation: "" },
    { id: "q1", type: "quiz", question: "Q2", options: ["A", "B"], correct: 0, explanation: "why" },
    {
      id: "k0",
      type: "reply_keyboard",
      text: "",
      rows: [["A"]],
      resize: false,
      oneTime: false,
      placeholder: "",
    },
    {
      id: "k1",
      type: "reply_keyboard",
      text: "keys",
      rows: [["A", "B"]],
      resize: true,
      oneTime: true,
      placeholder: "pick",
    },
    { id: "k2", type: "remove_keyboard", text: "" },
    { id: "k3", type: "remove_keyboard", text: "remove" },
    {
      id: "s0",
      type: "select_menu",
      text: "empty select",
      placeholder: "",
      options: [],
      variable: "",
    },
    {
      id: "s1",
      type: "select_menu",
      text: "select",
      placeholder: "choose",
      options: ["A", "B"],
      variable: "v",
    },
    { id: "r0", type: "reaction", emoji: "👍", big: true },
    { id: "a0", type: "ask", text: "ask", variable: "" },
    { id: "a1", type: "ask", text: "ask", variable: "answer" },
    { id: "v0", type: "set_variable", variable: "", value: "x" },
    { id: "v1", type: "set_variable", variable: "v", value: "x" },
    { id: "pin", type: "pin_message" },
    { id: "d0", type: "delete_message", target: "bot_last" },
    { id: "d1", type: "delete_message", target: "user" },
    { id: "e0", type: "edit_message", text: "edit" },
    { id: "e1", type: "edit_message", text: "edit url", media: media("url", "video") },
    { id: "e2", type: "edit_message", text: "edit file", media: media("file", "document") },
    { id: "e3", type: "edit_message", text: "edit id", media: media("file_id", "sticker") },
    {
      id: "h0",
      type: "http_request",
      method: "GET",
      url: "https://example.test",
      body: "",
      variable: "",
    },
    {
      id: "h1",
      type: "http_request",
      method: "POST",
      url: "https://example.test/{secret:TOKEN}",
      body: '{"a":1}',
      variable: "resp",
    },
    { id: "g0", type: "goto", command: "missing" },
    { id: "dl", type: "delay", seconds: 1 },
    { id: "fs0", type: "fsm_set", step: "" },
    { id: "fs1", type: "fsm_set", step: "next" },
    { id: "fr", type: "fsm_reset" },
    { id: "fi0", type: "fsm_if", step: "", blocks: [] },
    {
      id: "fi1",
      type: "fsm_if",
      step: "next",
      blocks: [{ id: "fi-msg", type: "message", text: "step" }],
    },
    { id: "fl0", type: "fsm_listen", step: "", variable: "", blocks: [] },
    { id: "fl1", type: "fsm_listen", step: "next", variable: "reply", blocks: [] },
    {
      id: "ai0",
      type: "admin_if",
      permission: "settings",
      blocks: [{ id: "ai-msg", type: "message", text: "admin" }],
    },
    { id: "db0", type: "db_insert", table: "", values: [] },
    { id: "db1", type: "db_insert", table: "users", values: dbPair },
    { id: "db2", type: "db_insert", table: "users", values: [] },
    { id: "db3", type: "db_get", table: "", column: "", conditions: [], variable: "" },
    { id: "db4", type: "db_get", table: "users", column: "", conditions: [], variable: "id" },
    { id: "db5", type: "db_update", table: "", values: [], conditions: [] },
    { id: "db6", type: "db_update", table: "users", values: dbPair, conditions: dbPair },
    { id: "db7", type: "db_update", table: "users", values: [], conditions: [] },
    { id: "db8", type: "db_delete", table: "", conditions: [] },
    { id: "db9", type: "db_delete", table: "users", conditions: dbPair },
    { id: "em0", type: "embed", title: "", description: "", color: "" },
    { id: "em1", type: "embed", title: "T", description: "D", color: "#fff" },
    { id: "sr0", type: "set_role", action: "give", roleId: "" },
    { id: "sr1", type: "set_role", action: "remove", roleId: "123" },
  ];
};

const init: InitBlock[] = [
  {
    id: "adm",
    type: "admin",
    admins: [{ userId: "1", permissions: ["settings", "broadcast"] }],
  },
  { id: "menu0", type: "commands_menu", all: false, commands: [] },
  { id: "menu1", type: "commands_menu", all: true, commands: ["id-start"] },
  {
    id: "dbi",
    type: "db_init",
    tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
  },
];

const flow = (): Flow => ({
  commands: [
    cmd("start", richBlocks()),
    cmd("Привет", [{ id: "msg-trigger", type: "message", text: "hi" }], "message"),
    cmd("cb", [{ id: "cb-msg", type: "message", text: "cb" }], "callback"),
  ],
  init,
  layout: {},
  initPos: { c: 0, r: 0 },
});

describe("codegen branch coverage", () => {
  it("generates Telegram and Discord projects for both styles with all blocks", () => {
    for (const style of ["single", "multi"] as const) {
      for (const platform of ["telegram", "discord"] as const) {
        const files = generateBotFiles("demo", flow(), style, platform, {
          secretValues: { TOKEN: "x" },
          mediaPaths: new Map([["asset-1", "media/a.png"]]),
        });
        expect(Object.keys(files).length).toBeGreaterThan(1);
        const source = Object.values(files).join("\n");
        expect(source).toContain("users");
        if (platform === "discord") expect(source).toContain("discord.Embed");
      }
    }
  });

  it("handles flows without secrets, schedules, databases or slash commands", () => {
    for (const style of ["single", "multi"] as const) {
      for (const platform of ["telegram", "discord"] as const) {
        const simple: Flow = {
          commands: [cmd("Привет", [{ id: "m", type: "message", text: "hi" }], "message")],
          init: [],
          layout: {},
          initPos: { c: 0, r: 0 },
        };
        const files = generateBotFiles("plain", simple, style, platform);
        expect(Object.keys(files).length).toBeGreaterThan(1);
      }
    }
  });

  it("covers scheduled/broadcast-only and secret variants", () => {
    const f = flow();
    for (const style of ["single", "multi"] as const) {
      for (const platform of ["telegram", "discord"] as const) {
        const withSecret = generateBotFiles("demo", f, style, platform);
        expect(withSecret["requirements.txt"]).toBeDefined();
        const withWebhook =
          platform === "telegram"
            ? generateBotFiles("demo", f, style, platform, {
                webhook: { port: 1, secret: "s", path: "/p", url: "https://x" },
              })
            : null;
        if (withWebhook) expect(Object.values(withWebhook).join("\n")).toContain("WEBHOOK_MODE");
      }
    }
  });
});

describe("telegram codegen remaining branches", () => {
  it("covers empty callback values, sticker captions, webhook-only imports and step listeners", () => {
    const media = (kind: MediaAttachment["kind"]): MediaAttachment => ({
      kind,
      source: "file_id",
      url: "",
      fileId: "file-1",
      file: "",
      name: "x",
    });
    const blocks: Block[] = [
      {
        id: "btns",
        type: "buttons",
        text: "pick",
        buttons: [{ label: "Fallback label", kind: "callback", value: "" }],
      },
      { id: "sticker", type: "message", text: "caption", media: media("sticker") },
      { id: "doc", type: "message", text: "", media: media("document") },
      { id: "doc2", type: "message", text: "caption2", media: media("document") },
      {
        id: "listen",
        type: "fsm_listen",
        step: "wait",
        variable: "",
        blocks: [
          { id: "pin", type: "pin_message" },
          {
            id: "http",
            type: "http_request",
            method: "GET",
            url: "https://example.test",
            body: "",
            variable: "reply",
          },
        ],
      },
      {
        id: "listen2",
        type: "fsm_listen",
        step: "wait2",
        variable: "",
        blocks: [
          {
            id: "http2",
            type: "http_request",
            method: "POST",
            url: "https://example.test/a",
            body: "",
            variable: "",
          },
        ],
      },
    ];
    const f: Flow = {
      commands: [cmd("start", blocks)],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
    };
    const plain = generateBotFiles("demo", f, "multi", "telegram");
    const all = Object.values(plain).join("\n");
    expect(all).toContain("Fallback label");
    expect(all).toContain("caption=");
    expect(all).toContain("sent_msg = None");
    expect(all).toContain("from api import http_request");

    const hooked = generateBotFiles("demo", f, "multi", "telegram", {
      webhook: { port: 1, secret: "s", path: "/p", url: "https://x" },
    });
    expect(hooked["main.py"]).toContain("from aiogram.types import Update");

    const secretStep: Flow = {
      commands: [
        cmd("start", [
          {
            id: "listen3",
            type: "fsm_listen",
            step: "wait3",
            variable: "",
            blocks: [
              {
                id: "http3",
                type: "http_request",
                method: "POST",
                url: "https://example.test/a",
                body: "secret {secret:TOKEN}",
                variable: "",
              },
            ],
          },
        ]),
      ],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
    };
    const secretFiles = generateBotFiles("demo", secretStep, "multi", "telegram");
    expect(secretFiles["handlers/steps.py"]).toContain("fmt_secrets, http_request");
  });
});
