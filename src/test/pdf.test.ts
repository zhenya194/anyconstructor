import { describe, expect, it } from "vitest";

import { buildPdf, type PdfPageImage } from "@/lib/music/pdf";

function fakeJpeg(): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
}

function pages(count = 2): PdfPageImage[] {
  return Array.from({ length: count }, (_unused, index) => ({
    jpeg: fakeJpeg(),
    width: 2080,
    height: 504 + index,
  }));
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function asciiOf(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
}

describe("buildPdf", () => {
  it("produces a well-formed PDF with a valid xref table", async () => {
    const blob = buildPdf(pages(2), { title: "Test Etude" });
    const bytes = await blobBytes(blob);
    const text = asciiOf(bytes);

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Type /Catalog");
    expect(text).toContain("/Count 2");
    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/Filter /DCTDecode");
    expect((text.match(/\/Type \/Page[^s]/g) ?? []).length).toBe(2);

    // Every xref entry must point at the start of an "N 0 obj" header.
    const xref = text.slice(text.indexOf("xref\n"));
    const startXref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(startXref).toBeGreaterThan(0);
    const offsets = [...xref.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets.length).toBe(bytes.length > 0 ? 10 : 0); // 1 catalog + 1 pages + 2 fonts + 2x3 objects
    for (const [index, offset] of offsets.entries()) {
      const header = asciiOf(bytes.subarray(offset, offset + 16));
      expect(header).toContain(`${index + 1} 0 obj`);
    }
  });

  it("escapes parentheses in the title", async () => {
    const blob = buildPdf(pages(1), { title: "Bach (arr.) \\ opus" });
    const text = asciiOf(await blobBytes(blob));
    expect(text).toContain("Bach \\(arr.\\) \\\\ opus");
  });

  it("refuses to build an empty document", () => {
    expect(() => buildPdf([], { title: "nope" })).toThrow();
  });

  it("keeps one page per image and numbers them", async () => {
    const blob = buildPdf(pages(3), { title: "Etude" });
    const text = asciiOf(await blobBytes(blob));
    expect(text).toContain("Page 1 / 3");
    expect(text).toContain("Page 2 / 3");
    expect(text).toContain("Page 3 / 3");
  });
});
