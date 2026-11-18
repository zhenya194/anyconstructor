/**
 * Dependency-free PDF export for the sheet-music constructor.
 *
 * The editor renders the score as inline SVGs, so each system is rasterized
 * to a JPEG through a canvas and then assembled into a real PDF by hand
 * (no PDF library). `buildPdf` is pure and runs in Node, which keeps the
 * page layout unit-testable; the rasterization helpers only touch the DOM
 * when they are called.
 */

export type PdfPageImage = { jpeg: Uint8Array; width: number; height: number };

const PAGE_W = 842;
const PAGE_H = 595;
const MARGIN = 32;
const TITLE_SIZE = 16;
const FOOTER_SIZE = 9;
const HEADER_BLOCK = 34;
const FOOTER_BLOCK = 22;

type PdfObject = { body: Uint8Array };

const encoder = new TextEncoder();

function ascii(text: string): Uint8Array {
  return encoder.encode(text);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Escapes a PDF literal string and keeps it inside Latin-1. */
function pdfString(value: string): string {
  const cleaned = Array.from(value, (char) => {
    const code = char.codePointAt(0) ?? 63;
    return code >= 32 && code <= 255 ? char : "?";
  }).join("");
  return cleaned.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function objectBody(text: string): Uint8Array {
  return ascii(text);
}

function streamObject(dict: string, stream: Uint8Array): Uint8Array {
  const header = ascii(`${dict}\n<< /Length ${stream.length} >>\nstream\n`);
  return concatBytes([header, stream, ascii("\nendstream")]);
}

/** Builds the ASCII content stream that places the image and the captions. */
function buildPageContent(
  imageName: string,
  img: PdfPageImage,
  title: string,
  pageNumber: number,
  pageCount: number,
): Uint8Array {
  const contentWidth = PAGE_W - MARGIN * 2;
  const availableHeight = PAGE_H - MARGIN - HEADER_BLOCK - FOOTER_BLOCK - MARGIN;
  const scale = Math.min(
    contentWidth / img.width,
    availableHeight / img.height,
    1, // never upscale a raster: the score already fills the SVG width
  );
  const drawWidth = img.width * scale;
  const drawHeight = img.height * scale;
  const x = (PAGE_W - drawWidth) / 2;
  const y = PAGE_H - MARGIN - HEADER_BLOCK - drawHeight;

  const commands = [
    `BT /F1 ${TITLE_SIZE} Tf ${MARGIN} ${PAGE_H - MARGIN - 6} Td (${pdfString(title)}) Tj ET`,
    `q ${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} Tm /${imageName} Do Q`,
    `BT /F2 ${FOOTER_SIZE} Tf ${PAGE_W / 2 - 30} ${MARGIN - 6} Td (Page ${pageNumber} / ${pageCount}) Tj ET`,
  ].join("\n");
  return ascii(commands);
}

/**
 * Assembles the final PDF document: one A4 landscape page per image, the
 * title in the top margin, "Page N / M" centered at the bottom.
 */
export function buildPdf(pages: PdfPageImage[], meta: { title: string }): Blob {
  if (pages.length === 0) throw new Error("buildPdf needs at least one page");

  const title = meta.title.trim() || "Score";
  const objects: PdfObject[] = [];

  // Fixed object ids: 1 catalog, 2 pages, 3/4 fonts, then per page a triple of
  // (page, image, content stream).
  const pageObjectId = (index: number) => 5 + index * 3;
  const imageObjectId = (index: number) => 6 + index * 3;
  const contentObjectId = (index: number) => 7 + index * 3;

  const kids = pages.map((_page, index) => `${pageObjectId(index)} 0 R`).join(" ");

  objects.push({ body: objectBody("<< /Type /Catalog /Pages 2 0 R >>") });
  objects.push({ body: objectBody(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`) });
  objects.push({
    body: objectBody("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"),
  });
  objects.push({
    body: objectBody("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  });

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]!;
    const pageNumber = index + 1;
    const content = buildPageContent(`Im${index}`, page, title, pageNumber, pages.length);
    objects.push({
      body: objectBody(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im${index} ${imageObjectId(index)} 0 R >> >> ` +
          `/Contents ${contentObjectId(index)} 0 R >>`,
      ),
    });
    objects.push({
      body: streamObject(
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        page.jpeg,
      ),
    });
    objects.push({ body: streamObject("", content) });
  }

  // Serialize, remembering the byte offset of every object for the xref table.
  const pieces: Uint8Array[] = [ascii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")];
  const offsets: number[] = [];
  let length = pieces[0]!.length;
  objects.forEach((object, index) => {
    offsets.push(length);
    const header = ascii(`${index + 1} 0 obj\n`);
    const footer = ascii("\nendobj\n");
    pieces.push(header, object.body, footer);
    length += header.length + object.body.length + footer.length;
  });

  const xrefStart = length;
  const count = objects.length + 1;
  const xrefLines = [`xref\n0 ${count}\n`];
  xrefLines.push("0000000000 65535 f \n");
  for (const offset of offsets) {
    xrefLines.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
  pieces.push(ascii(xrefLines.join("")));

  return new Blob([concatBytes(pieces).buffer as ArrayBuffer], { type: "application/pdf" });
}

/**
 * Rasterizes a live SVG element to a JPEG page image. The node is cloned so
 * the document on screen is left untouched; a white background is forced.
 */
export async function svgToPageImage(svg: SVGSVGElement, scale = 3): Promise<PdfPageImage> {
  if (typeof document === "undefined") {
    throw new Error("svgToPageImage requires a DOM — call it from the browser");
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const viewBox = svg.viewBox?.baseVal;
  const width = viewBox && viewBox.width > 0 ? viewBox.width : 1040;
  const height = viewBox && viewBox.height > 0 ? viewBox.height : 252;
  clone.setAttribute("width", String(Math.round(width)));
  clone.setAttribute("height", String(Math.round(height)));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!clone.querySelector("rect[fill='#ffffff']")) {
    const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", "0");
    background.setAttribute("y", "0");
    background.setAttribute("width", String(width));
    background.setAttribute("height", String(height));
    background.setAttribute("fill", "#ffffff");
    clone.insertBefore(background, clone.firstChild);
  }

  const source = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.width = Math.round(width * scale);
    image.height = Math.round(height * scale);
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not rasterize the score SVG"));
      image.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D context is not available in this browser");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const jpeg = await new Promise<Uint8Array>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Could not encode the page as JPEG"));
            return;
          }
          void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
        },
        "image/jpeg",
        0.92,
      );
    });
    return { jpeg, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Rasterizes every SVG under `root` (top to bottom) into one PDF document. */
export async function exportScorePdf(root: ParentNode, meta: { title: string }): Promise<Blob> {
  const svgs = Array.from(root.querySelectorAll("svg"));
  if (svgs.length === 0) throw new Error("Nothing to export — the score is not rendered yet");
  const pages: PdfPageImage[] = [];
  for (const svg of svgs) {
    // Prefer the viewBox aspect ratio; each system rasterizes to its own page.

    pages.push(await svgToPageImage(svg));
  }
  return buildPdf(pages, meta);
}
