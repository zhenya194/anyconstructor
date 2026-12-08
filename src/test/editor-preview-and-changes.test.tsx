import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EditorPreview } from "@/components/editor/EditorPreview";
import { FlowChanges } from "@/components/editor/FlowChanges";
import { nestedOptions } from "@/components/editor/blocks/nested-options";
import { sameDropTarget } from "@/components/editor/constants";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { diffFlows } from "@/lib/flow-diff";
import { parseFlow, newBlock } from "@/lib/flow";

function wrap(ui: React.ReactNode) {
  return render(<LocaleProvider initialLocale="en">{ui}</LocaleProvider>);
}

const flow = parseFlow({
  commands: [
    {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [{ id: "m1", type: "message", text: "Hi" }],
    },
    { id: "c2", trigger: "message", name: "hello", description: "", blocks: [] },
  ],
});

describe("EditorPreview", () => {
  it("selects a command from the preview header", () => {
    const onSelect = vi.fn();
    wrap(<EditorPreview flow={flow} previewId="c1" onSelect={onSelect} botName="Alpha" />);

    const buttons = screen.getAllByRole("button", { name: /start/ });
    fireEvent.click(buttons[0]!);
    expect(onSelect).toHaveBeenCalledWith("c1");
  });
});

describe("FlowChanges", () => {
  it("lists added, removed and changed commands", () => {
    const before = parseFlow({
      commands: [
        { id: "c1", trigger: "command", name: "start", description: "", blocks: [] },
        { id: "c3", trigger: "command", name: "old", description: "", blocks: [] },
      ],
    });
    const after = parseFlow({
      commands: [
        { id: "c1", trigger: "command", name: "start", description: "changed", blocks: [] },
        { id: "c2", trigger: "command", name: "new", description: "", blocks: [] },
      ],
    });

    wrap(<FlowChanges summary={diffFlows(before, after)} />);
    expect(screen.getByText("/new")).toBeInTheDocument();
    expect(screen.getByText("/old")).toBeInTheDocument();
    expect(screen.getByText("/start")).toBeInTheDocument();
  });

  it("renders nothing when the flows match", () => {
    const { container } = wrap(<FlowChanges summary={diffFlows(flow, flow)} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("nested container options", () => {
  it("labels every container kind", () => {
    expect(nestedOptions(en, newBlock("admin_if") as never)).toEqual({
      accent: "orange",
      footerNote: en.blocks.admin.footerNote,
    });
    expect(nestedOptions(en, newBlock("fsm_if") as never)).toEqual({
      accent: "green",
      footerNote: en.blocks.fsm.ifFooterNote,
    });
    expect(nestedOptions(en, newBlock("fsm_listen") as never)).toEqual({
      accent: "green",
      footerNote: en.blocks.fsm.listenFooterNote,
    });
  });
});

describe("sameDropTarget", () => {
  it("compares targets by kind and command identity", () => {
    expect(sameDropTarget(null, { kind: "init" })).toBe(false);
    expect(sameDropTarget({ kind: "init" }, { kind: "cmd", cid: "c1", parentId: null })).toBe(
      false,
    );
    expect(
      sameDropTarget(
        { kind: "cmd", cid: "c1", parentId: null },
        { kind: "cmd", cid: "c2", parentId: null },
      ),
    ).toBe(false);
    expect(
      sameDropTarget(
        { kind: "cmd", cid: "c1", parentId: null },
        { kind: "cmd", cid: "c1", parentId: null },
      ),
    ).toBe(true);
    expect(sameDropTarget({ kind: "init" }, { kind: "init" })).toBe(true);
  });
});
