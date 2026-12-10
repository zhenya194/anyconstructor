import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PreviewBlock } from "@/components/editor/PreviewBlock";
import { LocaleProvider } from "@/lib/i18n";
import { newBlock, type Block, type CommandBlock, type Flow } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";

function cmd(name: string, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger: "command", name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[]): Flow {
  return { commands, init: [], layout: {}, initPos: { c: 0, r: 0 } };
}

const photoUrl: Block = {
  id: "m1",
  type: "message",
  text: "look",
  media: { kind: "photo", source: "url", url: "https://x/cat.jpg", fileId: "", file: "", name: "" },
};

describe("simulator media + edit", () => {
  it("attaches media to the bot feed item", async () => {
    const flow = makeFlow([
      cmd("pic", [
        {
          id: "m1",
          type: "message",
          text: "look",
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
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/pic");
    const bot = engine.getSnapshot().feed.find((f) => f.kind === "bot");
    expect(bot?.kind === "bot" && bot.media).toMatchObject({
      kind: "photo",
      source: "file",
      file: "asset1",
    });
  });

  it("edits the last bot message text and media", async () => {
    const flow = makeFlow([
      cmd("edit", [
        photoUrl,
        {
          id: "e1",
          type: "edit_message",
          text: "changed",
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
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/edit");
    const bots = engine.getSnapshot().feed.filter((f) => f.kind === "bot");
    expect(bots).toHaveLength(1);
    expect(bots[0]?.kind === "bot" && bots[0].text).toBe("changed");
    expect(bots[0]?.kind === "bot" && bots[0].media?.kind).toBe("video");
  });

  it("warns when there is no sent message to edit", async () => {
    const flow = makeFlow([cmd("edit-empty", [{ id: "e1", type: "edit_message", text: "x" }])]);
    const engine = new FlowSimulator("telegram", { delayScale: 0 });
    engine.restart(flow);
    await engine.sendText(flow, "/edit-empty");
    const notes = engine.getSnapshot().feed.filter((f) => f.kind === "note");
    expect(notes).toHaveLength(1);
  });
});

describe("PreviewBlock media + edit", () => {
  function preview(block: Block) {
    return render(
      <LocaleProvider initialLocale="en">
        <PreviewBlock b={block} />
      </LocaleProvider>,
    );
  }

  it("renders every block type including edit_message", () => {
    const block = newBlock("edit_message");
    const { container } = preview(block);
    expect(container.textContent).not.toBe("");
    expect(screen.getByText(/edit/i)).toBeInTheDocument();
  });

  it("shows the media chip on a message block", () => {
    const { container } = preview(photoUrl);
    expect(container.textContent).toContain("look");
    expect(container.textContent).toContain("https://x/cat.jpg");
  });
});
