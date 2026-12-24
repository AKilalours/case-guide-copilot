import { createCanvas } from "@napi-rs/canvas";
import PDFDocument from "pdfkit";
import { PAGE_LINES } from "@cgc/schema";
import { Rng } from "./rng.js";

const FIXED_DATE = new Date(Date.UTC(2026, 0, 1));

function pages(text: string): string[][] {
  const lines = text.replace(/\n$/, "").split("\n");
  const out: string[][] = [];
  for (let i = 0; i < lines.length; i += PAGE_LINES) out.push(lines.slice(i, i + PAGE_LINES));
  return out.length ? out : [[]];
}

function pdfToBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "LETTER",
      margin: 54,
      autoFirstPage: false,
      info: { Producer: "case-guide-copilot sample generator", CreationDate: FIXED_DATE, ModDate: FIXED_DATE },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    build(doc);
    doc.end();
  });
}

/** Digital PDF with a text layer: one canonical line per printed line, same pagination. */
export function renderPdf(text: string): Promise<Buffer> {
  return pdfToBuffer((doc) => {
    for (const page of pages(text)) {
      doc.addPage();
      doc.font("Courier").fontSize(9.5);
      page.forEach((line, i) => doc.text(line, 54, 54 + i * 16, { lineBreak: false }));
    }
  });
}

/** Scanned-looking page images: off-white paper, slight skew, specks, uneven ink. No text layer. */
export function renderScanPages(text: string, seed: number): Buffer[] {
  const rng = new Rng(seed);
  return pages(text).map((page) => {
    const W = 1275, H = 1650; // letter at 150 dpi
    const c = createCanvas(W, H);
    const g = c.getContext("2d");
    g.fillStyle = "#f3efe4";
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(120,110,90,${0.02 + rng.next() * 0.03})`;
      g.fillRect(0, rng.int(0, H), W, rng.int(2, 12));
    }
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(((rng.next() - 0.5) * 2.2 * Math.PI) / 180);
    g.translate(-W / 2 + rng.int(-12, 12), -H / 2 + rng.int(-10, 10));
    g.font = "20px Courier, 'Courier New', monospace";
    g.textBaseline = "top";
    page.forEach((line, i) => {
      const ink = rng.int(20, 70);
      g.fillStyle = `rgb(${ink},${ink},${ink + 5})`;
      g.fillText(line, 110, 110 + i * 34);
    });
    g.restore();
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(30,30,30,${0.15 + rng.next() * 0.5})`;
      const s = rng.next() < 0.9 ? 1 : 2;
      g.fillRect(rng.int(0, W), rng.int(0, H), s, s);
    }
    return c.toBuffer("image/png");
  });
}

/** Image-only PDF built from the scanned page images. */
export function renderScanPdf(images: Buffer[]): Promise<Buffer> {
  return pdfToBuffer((doc) => {
    for (const img of images) {
      doc.addPage({ margin: 0 });
      doc.image(img, 0, 0, { width: 612, height: 792 });
    }
  });
}
