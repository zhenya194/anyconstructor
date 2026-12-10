import { describe, expect, it } from "vitest";

import { MEDIA_UPLOAD_LIMITS, newBlock, normalizeMediaAttachment, parseFlow } from "@/lib/flow";

function blocks(raw: unknown[]) {
  return parseFlow({
    commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: raw }],
  }).commands[0]!.blocks;
}

describe("media attachments in flow", () => {
  it("keeps a URL photo on a message block and clears other sources", () => {
    const [b] = blocks([
      {
        id: "m1",
        type: "message",
        text: "look",
        media: {
          kind: "photo",
          source: "url",
          url: "https://example.com/cat.jpg",
          fileId: "should-clear",
          file: "asset1",
          name: "cat.jpg",
        },
      },
    ]);
    expect(b).toEqual({
      id: "m1",
      type: "message",
      text: "look",
      media: {
        kind: "photo",
        source: "url",
        url: "https://example.com/cat.jpg",
        fileId: "",
        file: "",
        name: "cat.jpg",
      },
    });
  });

  it("keeps file_id and uploaded-file sources", () => {
    expect(
      normalizeMediaAttachment({ kind: "sticker", source: "file_id", fileId: "CAADBQAD" }),
    ).toEqual({
      kind: "sticker",
      source: "file_id",
      url: "",
      fileId: "CAADBQAD",
      file: "",
      name: "",
    });
    expect(
      normalizeMediaAttachment({
        kind: "video",
        source: "file",
        file: "asset-1_A",
        name: "clip.mp4",
      }),
    ).toMatchObject({ kind: "video", source: "file", file: "asset-1_A", name: "clip.mp4" });
  });

  it("defaults unknown kind/source and drops unusable attachments", () => {
    expect(
      normalizeMediaAttachment({ kind: "nope", source: "nope", url: "https://x/y.png" }),
    ).toMatchObject({
      kind: "photo",
      source: "url",
    });
    expect(normalizeMediaAttachment({ kind: "photo", source: "url", url: "  " })).toBeUndefined();
    expect(
      normalizeMediaAttachment({ kind: "photo", source: "file", file: "../evil" }),
    ).toBeUndefined();
    expect(normalizeMediaAttachment("nope")).toBeUndefined();
    expect(normalizeMediaAttachment(undefined)).toBeUndefined();
  });

  it("omits empty media so plain messages stay unchanged", () => {
    const [b] = blocks([
      { id: "m1", type: "message", text: "hi", media: { kind: "photo", source: "url" } },
    ]);
    expect(b).toEqual({ id: "m1", type: "message", text: "hi" });
  });

  it("normalizes edit_message blocks with optional media", () => {
    const [b] = blocks([
      {
        id: "e1",
        type: "edit_message",
        text: "new text",
        media: { kind: "animation", source: "url", url: "https://x/a.gif" },
      },
      { id: "e2", type: "edit_message" },
    ]);
    expect(b).toMatchObject({ type: "edit_message", text: "new text" });
    expect((b as { media?: unknown }).media).toMatchObject({
      kind: "animation",
      url: "https://x/a.gif",
    });
    expect(blocks([{ id: "e2", type: "edit_message" }])[0]).toEqual({
      id: "e2",
      type: "edit_message",
      text: "",
    });
  });

  it("creates an edit_message block from the factory", () => {
    expect(newBlock("edit_message")).toMatchObject({ type: "edit_message", text: "" });
    expect(newBlock("message")).toEqual(expect.objectContaining({ type: "message", text: "" }));
    expect(newBlock("message")).not.toHaveProperty("media");
  });

  it("caps uploads per kind (photo 1 MB, video 200 MB)", () => {
    expect(MEDIA_UPLOAD_LIMITS["photo"]).toBe(1024 * 1024);
    expect(MEDIA_UPLOAD_LIMITS["video"]).toBe(200 * 1024 * 1024);
    expect(MEDIA_UPLOAD_LIMITS["document"]).toBe(200 * 1024 * 1024);
  });
});
