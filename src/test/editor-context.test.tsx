import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useEditor } from "@/components/editor/EditorContext";

function BareEditorConsumer() {
  useEditor();
  return <p>unreachable</p>;
}

describe("useEditor", () => {
  it("throws when used outside an EditorContext provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<BareEditorConsumer />)).toThrow(
      "useEditor must be used within an EditorContext provider",
    );
    expect(screen.queryByText("unreachable")).not.toBeInTheDocument();
  });
});
