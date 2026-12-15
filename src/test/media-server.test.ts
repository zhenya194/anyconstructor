import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { parseAppError } from "@/lib/errors";

/**
 * Integration tests for the uploaded-media store against a real throwaway
 * SQLite file and media directory (same pattern as db-server.test.ts).
 */

const serverMock = vi.hoisted(() => {
  const cookies = new Map<string, string>();
  return { cookies };
});

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (name: string) => serverMock.cookies.get(name),
  setCookie: (name: string, value: string) => {
    serverMock.cookies.set(name, value);
  },
  deleteCookie: (name: string) => {
    serverMock.cookies.delete(name);
  },
  getRequestHeader: () => undefined,
  getRequestIP: () => "203.0.113.7",
}));

const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-media-"));
const mediaDir = path.join(dir, "media");
process.env["ANYCONSTRUCTOR_DB_PATH"] = path.join(dir, "app.db");
process.env["ANYCONSTRUCTOR_MEDIA_PATH"] = mediaDir;
process.env["ANYCONSTRUCTOR_SECRET_KEY"] = "media-test-key";
delete process.env["ADMIN_EMAIL"];
delete process.env["ADMIN_PASSWORD"];

const db = await import("@/lib/db.server");
const media = await import("@/lib/media.server");
const { parseFlow } = await import("@/lib/flow");

afterAll(() => {
  delete process.env["ANYCONSTRUCTOR_DB_PATH"];
  delete process.env["ANYCONSTRUCTOR_MEDIA_PATH"];
  delete process.env["ANYCONSTRUCTOR_SECRET_KEY"];
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL files locked while the module handle is open.
  }
});

const owner = db.createUser("owner@example.test", "owner-pass-123", "Owner");
const bot = db.createBot(owner.id, "MediaBot", "telegram", { commands: [] });

describe("media store", () => {
  it("round-trips an uploaded photo: metadata, bytes, listing, project path", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0x02, 0x03]);
    const record = await media.storeBotMedia(bot.id, "photo", bytes, "image/jpeg", "cat.jpg");
    expect(record.kind).toBe("photo");
    expect(record.name).toBe("cat.jpg");
    expect(record.ext).toBe(".jpg");
    expect(record.size).toBe(bytes.length);
    expect(media.mediaProjectPath(record)).toBe(`media/${record.id}.jpg`);
    expect([...(media.readBotMediaBytes(record) ?? [])]).toEqual([...bytes]);
    expect(media.botMediaFileSize(record)).toBe(bytes.length);

    expect(await media.getBotMedia(bot.id, record.id)).toMatchObject({ id: record.id });
    expect(await media.getBotMedia("other-bot", record.id)).toBeNull();
    expect((await media.listBotMedia(bot.id)).map((r) => r.id)).toContain(record.id);

    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [
            {
              id: "m1",
              type: "message",
              text: "hi",
              media: { kind: "photo", source: "file", file: record.id, name: "cat.jpg" },
            },
            {
              id: "e1",
              type: "edit_message",
              text: "edited",
              media: { kind: "photo", source: "file", file: "missing-asset", name: "" },
            },
          ],
        },
      ],
    });
    const assets = await media.mediaAssetsForFlow(bot.id, flow);
    expect(Object.keys(assets.files)).toEqual([`media/${record.id}.jpg`]);
    expect([...assets.files[`media/${record.id}.jpg`]!]).toEqual([...bytes]);
    expect(assets.missing).toEqual(["missing-asset"]);
  });

  it("rejects an oversized photo and a mismatched type with coded errors", async () => {
    const big = new Uint8Array(1024 * 1024 + 1);
    await expect(
      media.storeBotMedia(bot.id, "photo", big, "image/jpeg", "big.jpg"),
    ).rejects.toThrow(/appError:mediaTooLarge/);
    let caught: unknown;
    try {
      await media.storeBotMedia(bot.id, "photo", big, "image/jpeg", "big.jpg");
    } catch (err) {
      caught = err;
    }
    expect(parseAppError(caught)?.code).toBe("mediaTooLarge");
    expect(parseAppError(caught)?.params).toEqual([String(1024 * 1024 + 1), String(1024 * 1024)]);

    await expect(
      media.storeBotMedia(bot.id, "video", new Uint8Array([1]), "image/png", "clip.mp4"),
    ).rejects.toThrow(/appError:mediaTypeMismatch/);
    await expect(
      media.storeBotMedia(bot.id, "photo", new Uint8Array(0), "image/jpeg", "x.jpg"),
    ).rejects.toThrow(/appError:mediaEmpty/);
  });

  it("accepts a large video within the 200 MB cap shape (small stand-in)", async () => {
    const record = await media.storeBotMedia(
      bot.id,
      "video",
      new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
      "video/mp4",
      "clip.mp4",
    );
    expect(record.ext).toBe(".mp4");
    expect(media.mediaProjectPath(record)).toMatch(/^media\/.+\.mp4$/);
  });

  it("deletes bytes and rows, and removes the bot directory", async () => {
    const record = await media.storeBotMedia(
      bot.id,
      "document",
      new Uint8Array([1, 2, 3]),
      "application/pdf",
      "doc.pdf",
    );
    const file = path.join(mediaDir, bot.id, `${record.id}.pdf`);
    expect(existsSync(file)).toBe(true);
    expect(await media.deleteBotMedia(bot.id, record.id)).toBe(true);
    expect(existsSync(file)).toBe(false);
    expect(await media.getBotMedia(bot.id, record.id)).toBeNull();
    expect(await media.deleteBotMedia(bot.id, record.id)).toBe(false);

    media.removeBotMediaDir(bot.id);
    expect(existsSync(path.join(mediaDir, bot.id))).toBe(false);
  });

  it("guards invalid asset ids and missing files", async () => {
    expect(await media.getBotMedia(bot.id, "../escape")).toBeNull();
    expect(await media.deleteBotMedia(bot.id, "bad id!")).toBe(false);
    expect(media.readBotMediaBytes({ botId: bot.id, id: "nope", ext: "" })).toBeNull();
    expect(media.botMediaFileSize({ botId: bot.id, id: "nope", ext: "" })).toBe(0);
  });

  it("derives the extension from the MIME type when the name has none", async () => {
    const fromMime = await media.storeBotMedia(
      bot.id,
      "photo",
      new Uint8Array([1]),
      "image/png",
      "snapshot",
    );
    expect(fromMime.ext).toBe(".png");

    const unknown = await media.storeBotMedia(
      bot.id,
      "document",
      new Uint8Array([1]),
      "text/plain",
      "README",
    );
    expect(unknown.ext).toBe("");
  });

  it("only renders passive image/video/audio types inline", () => {
    expect(media.isInlineMediaMime("image/png")).toBe(true);
    expect(media.isInlineMediaMime("video/mp4; codecs=h264")).toBe(true);
    expect(media.isInlineMediaMime("audio/mpeg")).toBe(true);
    // Active content is downloaded: SVG can script, HTML is not media at all.
    expect(media.isInlineMediaMime("image/svg+xml")).toBe(false);
    expect(media.isInlineMediaMime("text/html")).toBe(false);
    expect(media.isInlineMediaMime("application/pdf")).toBe(false);
  });

  it("rejects an unknown media kind instead of skipping its caps", async () => {
    await expect(
      media.storeBotMedia(
        bot.id,
        // Falls outside MEDIA_KINDS: a cast is what the raw upload endpoint does.
        "hologram" as never,
        new Uint8Array([1]),
        "image/png",
        "x.png",
      ),
    ).rejects.toThrow(/appError:mediaTypeMismatch/);
  });

  it("rejects an unknown type without an extension", async () => {
    await expect(
      media.storeBotMedia(
        bot.id,
        "photo",
        new Uint8Array([1]),
        "application/octet-stream",
        "noext",
      ),
    ).rejects.toThrow(/appError:mediaTypeMismatch/);
  });

  it("finds file media inside nested admin and fsm blocks", async () => {
    const record = await media.storeBotMedia(
      bot.id,
      "photo",
      new Uint8Array([9, 9]),
      "image/png",
      "nested.png",
    );
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [
            {
              id: "a1",
              type: "admin_if",
              permission: "stats",
              blocks: [
                {
                  id: "m1",
                  type: "message",
                  text: "hi",
                  media: {
                    kind: "photo",
                    source: "file",
                    file: record.id,
                    name: "nested.png",
                  },
                },
              ],
            },
            {
              id: "f1",
              type: "fsm_if",
              step: "waiting",
              blocks: [
                {
                  id: "e1",
                  type: "edit_message",
                  text: "edited",
                  media: {
                    kind: "photo",
                    source: "file",
                    file: record.id,
                    name: "nested.png",
                  },
                },
              ],
            },
          ],
        },
      ],
      standaloneBlocks: [
        {
          id: "s1",
          type: "message",
          text: "loose",
          media: {
            kind: "photo",
            source: "file",
            file: record.id,
            name: "nested.png",
          },
        },
      ],
    });
    const assets = await media.mediaAssetsForFlow(bot.id, flow);
    expect(Object.keys(assets.files)).toEqual([`media/${record.id}.png`]);
    expect(assets.missing).toEqual([]);
  });

  it("rejects uploads with an unexpected extension or no extension at all", () => {
    expect(() => media.assertMediaUpload("photo", new Uint8Array([1]), "", "still.xyz")).toThrow(
      /appError:mediaTypeMismatch/,
    );
    expect(() => media.assertMediaUpload("photo", new Uint8Array([1]), "", "no-extension")).toThrow(
      /appError:mediaTypeMismatch/,
    );
  });
});

describe("media remaining branches", () => {
  it("stores a document with an invalid extension and walks flows without standalone blocks", async () => {
    const record = await media.storeBotMedia(
      bot.id,
      "document",
      new Uint8Array([1, 2]),
      "text/plain",
      "notes.!!!",
    );
    expect(record.ext).toBe("");
    const flow = {
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "m1",
              type: "message",
              text: "file",
              media: { kind: "document", source: "file", file: record.id, name: "notes.!!!" },
            },
          ],
        },
      ],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
      connections: [],
      standaloneBlocks: undefined,
    } as never;
    const assets = await media.mediaAssetsForFlow(bot.id, flow);
    expect(Object.keys(assets.files)).toEqual([`media/${record.id}`]);
  });

  it("accepts a document upload with no prefix or extension rules", () => {
    expect(() =>
      media.assertMediaUpload("document", new Uint8Array([1]), "application/pdf", "doc.pdf"),
    ).not.toThrow();
  });

  it("maps a row with an unknown kind to document", async () => {
    const record = await media.storeBotMedia(
      bot.id,
      "document",
      new Uint8Array([3]),
      "application/pdf",
      "odd.pdf",
    );
    db.insertBotMedia({
      ...record,
      id: "odd-kind-asset",
      kind: "hologram" as never,
    });
    expect(await media.getBotMedia(bot.id, "odd-kind-asset")).toMatchObject({ kind: "document" });
  });
});
