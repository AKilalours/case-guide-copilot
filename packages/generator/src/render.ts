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

export type Noise = "scan" | "fax";

/**
 * Scanned-looking page images, no text layer.
 * "scan": off-white paper, slight skew, specks, uneven ink (dev and held-out sets).
 * "fax": lower resolution, up to 3 degrees of skew, heavy specks, dark streaks, faded bands (stress set).
 */
export function renderScanPages(text: string, seed: number, noise: Noise = "scan"): Buffer[] {
  if (noise === "fax") return renderFaxPages(text, seed);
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

function renderFaxPages(text: string, seed: number): Buffer[] {
  const rng = new Rng(seed);
  return pages(text).map((page) => {
    const W = 850, H = 1100; // letter at 100 dpi, typical fine-mode fax
    const c = createCanvas(W, H);
    const g = c.getContext("2d");
    g.fillStyle = "#f7f7f4";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(((rng.next() - 0.5) * 6 * Math.PI) / 180);
    g.translate(-W / 2 + rng.int(-18, 18), -H / 2 + rng.int(-14, 14));
    g.font = "14px Courier, 'Courier New', monospace";
    g.textBaseline = "top";
    page.forEach((line, i) => {
      const ink = rng.int(10, 90);
      g.fillStyle = `rgb(${ink},${ink},${ink})`;
      const x = 70 + rng.int(-2, 2), y = 70 + i * 23;
      g.fillText(line, x, y);
      if (rng.chance(0.5)) {
        g.globalAlpha = 0.35; // smeared second impression
        g.fillText(line, x + 1, y + 1);
        g.globalAlpha = 1;
      }
    });
    g.restore();
    for (let i = 0; i < rng.int(2, 5); i++) {
      g.fillStyle = `rgba(247,247,244,${0.55 + rng.next() * 0.3})`; // faded band from a dirty roller
      g.fillRect(0, rng.int(60, H - 60), W, rng.int(6, 16));
    }
    for (let i = 0; i < rng.int(1, 3); i++) {
      g.fillStyle = "rgba(20,20,20,0.55)"; // dark streak across the page
      g.fillRect(0, rng.int(0, H), W, rng.int(1, 3));
    }
    for (let i = 0; i < 7000; i++) {
      g.fillStyle = `rgba(20,20,20,${0.2 + rng.next() * 0.6})`;
      const s = rng.next() < 0.85 ? 1 : 2;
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
