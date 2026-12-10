import { describe, expect, it } from "vitest";

import { generateBotFiles } from "@/lib/codegen";
import { parseFlow } from "@/lib/flow";

function flowWith(blocks: unknown[]) {
  return parseFlow({
    commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks }],
  });
}

const mediaPaths = new Map([["asset1", "media/asset1.jpg"]]);

function botPy(flow: ReturnType<typeof flowWith>, platform: "telegram" | "discord" = "telegram") {
  const files = generateBotFiles("TestBot", flow, "single", platform, { mediaPaths });
  return files["bot.py"]!;
}

describe("Telegram media codegen", () => {
  it("sends a URL photo with caption", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "look",
          media: {
            kind: "photo",
            source: "url",
            url: "https://x/cat.jpg",
            fileId: "",
            file: "",
            name: "",
          },
        },
      ]),
    );
    expect(code).toContain('answer_photo("https://x/cat.jpg", caption="look")');
  });

  it("sends a file_id video without a formatted caption placeholder", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "",
          media: {
            kind: "video",
            source: "file_id",
            url: "",
            fileId: "BAACAgIA",
            file: "",
            name: "",
          },
        },
      ]),
    );
    expect(code).toContain('answer_video("BAACAgIA")');
    expect(code).not.toContain("caption=");
  });

  it("sends an uploaded sticker via FSInputFile and imports it", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "ignored",
          media: {
            kind: "sticker",
            source: "file",
            url: "",
            fileId: "",
            file: "asset1",
            name: "s.webp",
          },
        },
      ]),
    );
    expect(code).toContain("FSInputFile");
    expect(code).toContain('answer_sticker(FSInputFile("media/asset1.jpg"))');
    expect(code).not.toContain("caption=");
  });

  it("tracks sent_msg when a later block edits the message", () => {
    const code = botPy(
      flowWith([
        { id: "m1", type: "message", text: "v1" },
        { id: "e1", type: "edit_message", text: "v2" },
      ]),
    );
    expect(code).toContain("sent_msg = None");
    expect(code).toContain("sent_msg = await message.answer");
    expect(code).toContain('await sent_msg.edit_text("v2")');
  });

  it("edits media via InputMediaPhoto with the new caption", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "v1",
          media: {
            kind: "photo",
            source: "url",
            url: "https://x/1.jpg",
            fileId: "",
            file: "",
            name: "",
          },
        },
        {
          id: "e1",
          type: "edit_message",
          text: "v2",
          media: { kind: "photo", source: "file", url: "", fileId: "", file: "asset1", name: "" },
        },
      ]),
    );
    expect(code).toContain("InputMediaPhoto");
    expect(code).toContain(
      'edit_media(media=InputMediaPhoto(FSInputFile("media/asset1.jpg"), caption="v2"))',
    );
  });

  it("multi-file mode imports FSInputFile in the handler module", () => {
    const files = generateBotFiles(
      "TestBot",
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "",
          media: {
            kind: "document",
            source: "file",
            url: "",
            fileId: "",
            file: "asset1",
            name: "d.pdf",
          },
        },
      ]),
      "multi",
      "telegram",
      { mediaPaths },
    );
    const handler = Object.values(files).find((c) => c.includes("answer_document"));
    expect(handler).toContain("FSInputFile");
  });
});

describe("Discord media codegen", () => {
  it("attaches an uploaded file with discord.File", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "hi",
          media: {
            kind: "photo",
            source: "file",
            url: "",
            fileId: "",
            file: "asset1",
            name: "cat.jpg",
          },
        },
      ]),
      "discord",
    );
    expect(code).toContain('discord.File("media/asset1.jpg")');
    expect(code).toContain("file=discord.File");
  });

  it("appends a URL media link as text", () => {
    const code = botPy(
      flowWith([
        {
          id: "m1",
          type: "message",
          text: "hi",
          media: {
            kind: "video",
            source: "url",
            url: "https://x/clip.mp4",
            fileId: "",
            file: "",
            name: "",
          },
        },
      ]),
      "discord",
    );
    expect(code).toContain('"https://x/clip.mp4"');
    expect(code).not.toContain("discord.File");
  });

  it("edits the last message content and attachments", () => {
    const code = botPy(
      flowWith([
        { id: "m1", type: "message", text: "v1" },
        {
          id: "e1",
          type: "edit_message",
          text: "v2",
          media: {
            kind: "document",
            source: "file",
            url: "",
            fileId: "",
            file: "asset1",
            name: "d.pdf",
          },
        },
      ]),
      "discord",
    );
    expect(code).toContain("sent_msg.edit(content=");
    expect(code).toContain("attachments=[discord.File");
  });
});
