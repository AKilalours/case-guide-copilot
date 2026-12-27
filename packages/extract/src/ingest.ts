import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { PAGE_LINES } from "@cgc/schema";

const run = promisify(execFile);

export interface Line {
  page: number;
  line: number;
  text: string;
}
export interface IngestedDoc {
  docId: string;
  source: "text" | "pdf-text" | "ocr";
  pages: number;
  lines: Line[];
}

/** What the pipeline may see for a case: its id and the delivered files. Nothing else. */
export interface CaseInput {
  caseId: string;
  documents: { docId: string; files: string[] }[];
}

export async function loadCase(caseDir: string): Promise<CaseInput> {
  return JSON.parse(await readFile(join(caseDir, "case.json"), "utf8")) as CaseInput;
}

/**
 * Turn one delivered document into numbered lines.
 * Citations use a printed-page convention: PAGE_LINES lines per page, blank lines counted.
 * For PDFs and scans the line number is recovered from the vertical position on the page.
 */
export async function ingest(caseDir: string, doc: { docId: string; files: string[] }, cacheDir?: string): Promise<IngestedDoc> {
  const txt = doc.files.find((f) => f.endsWith(".txt"));
  const pngs = doc.files.filter((f) => f.endsWith(".png")).sort((a, b) => pageNo(a) - pageNo(b));
  const pdf = doc.files.find((f) => f.endsWith(".pdf"));
  if (txt) return fromText(doc.docId, await readFile(join(caseDir, txt), "utf8"));
  if (pngs.length) return fromScan(doc.docId, pngs.map((p) => join(caseDir, p)), cacheDir);
  if (pdf) {
    const d = await fromPdf(doc.docId, await readFile(join(caseDir, pdf)));
    if (d.lines.length) return d;
    throw new Error(`${doc.docId}: PDF has no text layer and no page images were supplied`);
  }
  throw new Error(`${doc.docId}: no readable file`);
}

const pageNo = (f: string) => Number(/-p(\d+)\.png$/.exec(f)?.[1] ?? 0);

export function fromText(docId: string, text: string): IngestedDoc {
  const raw = text.replace(/\n$/, "").split("\n");
  const lines = raw
    .map((t, i) => ({ page: Math.floor(i / PAGE_LINES) + 1, line: (i % PAGE_LINES) + 1, text: t }))
    .filter((l) => l.text.trim() !== "");
  return { docId, source: "text", pages: Math.max(1, Math.ceil(raw.length / PAGE_LINES)), lines };
}

// ---------------------------------------------------------------------------------------------
// Positional pages (PDF text layer or OCR): rows with a vertical position, top of page = small y.

interface Row {
  y: number;
  text: string;
}

/** Most common spacing between neighbouring rows, robust to blank-line jumps. */
function pitchOf(pages: Row[][]): number {
  const diffs: number[] = [];
  for (const rows of pages) for (let i = 1; i < rows.length; i++) diffs.push(rows[i]!.y - rows[i - 1]!.y);
  const pos = diffs.filter((d) => d > 1).sort((a, b) => a - b);
  if (!pos.length) return 1;
  const m = pos[Math.floor(pos.length * 0.25)]!; // lower quartile is a single-line step
  const singles = pos.filter((d) => d < m * 1.5);
  return singles[Math.floor(singles.length / 2)]!;
}

/**
 * Number rows by vertical position. Page 1 starts at line 1 (every record opens with its header);
 * later pages are placed against page 1's top row.
 */
function numberRows(docId: string, pages: Row[][], source: IngestedDoc["source"]): IngestedDoc {
  const pitch = pitchOf(pages);
  const top = pages[0]?.[0]?.y ?? 0;
  const lines: Line[] = [];
  pages.forEach((rows, p) => {
    for (const r of rows) {
      const line = Math.round((r.y - top) / pitch) + 1;
      if (line >= 1 && line <= PAGE_LINES && r.text.trim()) lines.push({ page: p + 1, line, text: r.text });
    }
  });
  // Two rows can round to one line on a noisy page; keep both text pieces on that line.
  const merged: Line[] = [];
  for (const l of lines) {
    const prev = merged[merged.length - 1];
    if (prev && prev.page === l.page && prev.line === l.line) prev.text += " " + l.text;
    else merged.push({ ...l });
  }
  return { docId, source, pages: Math.max(1, pages.length), lines: merged };
}

export async function fromPdf(docId: string, data: Buffer): Promise<IngestedDoc> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  const pages: Row[][] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const h = page.getViewport({ scale: 1 }).height;
    const content = await page.getTextContent();
    const byY = new Map<number, { x: number; s: string }[]>();
    for (const it of content.items) {
      if (!("str" in it) || !it.str) continue;
      const y = Math.round((h - it.transform[5]) * 10) / 10;
      (byY.get(y) ?? byY.set(y, []).get(y)!).push({ x: it.transform[4], s: it.str });
    }
    pages.push(
      [...byY.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([y, parts]) => ({ y, text: parts.sort((a, b) => a.x - b.x).map((q) => q.s).join("") })),
    );
  }
  return numberRows(docId, pages, "pdf-text");
}

// ---------------------------------------------------------------------------------------------
// OCR with the Tesseract CLI (TSV output gives word boxes).

interface Word {
  key: string;
  conf: number;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

async function tesseractTsv(png: string, cacheDir?: string): Promise<string> {
  const bytes = await readFile(png);
  const key = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const cached = cacheDir ? join(cacheDir, `${key}.tsv`) : undefined;
  if (cached) {
    try {
      return await readFile(cached, "utf8");
    } catch {
      /* not cached yet */
    }
  }
  const { stdout } = await run("tesseract", [png, "-", "--psm", "6", "tsv"], { maxBuffer: 32 << 20 });
  if (cached && cacheDir) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(cached, stdout);
  }
  return stdout;
}

/** Words from Tesseract TSV, minus speck noise (low confidence tokens with no letters or digits). */
function parseTsv(tsv: string): { width: number; words: Word[] } {
  const out: Word[] = [];
  let width = 0;
  for (const row of tsv.split("\n").slice(1)) {
    const c = row.split("\t");
    if (c.length < 12) continue;
    if (c[0] === "1") width = +c[8]!;
    if (c[0] !== "5" || !c[11]!.trim()) continue;
    const text = c[11]!.trim();
    const conf = +c[10]!;
    if (!/[A-Za-z0-9$]/.test(text) && conf < 60) continue;
    if (text.length === 1 && conf < 30) continue;
    out.push({ key: `${c[2]}.${c[3]}.${c[4]}`, conf, x: +c[6]!, y: +c[7]!, w: +c[8]!, h: +c[9]!, text });
  }
  return { width, words: out };
}

/** Rows from OCR words, corrected for page skew (rotation about the page centre) so rows stay level. */
function ocrRows({ width, words }: { width: number; words: Word[] }): Row[] {
  const cx = width / 2;
  const groups = new Map<string, Word[]>();
  for (const w of words) (groups.get(w.key) ?? groups.set(w.key, []).get(w.key)!).push(w);
  // Skew: median slope of word centres along each OCR line.
  const slopes: number[] = [];
  for (const ws of groups.values()) {
    if (ws.length < 3) continue;
    const a = ws[0]!, b = ws[ws.length - 1]!;
    const dx = b.x + b.w / 2 - (a.x + a.w / 2);
    if (dx > 200) slopes.push((b.y + b.h / 2 - (a.y + a.h / 2)) / dx);
  }
  slopes.sort((p, q) => p - q);
  const slope = slopes.length ? slopes[Math.floor(slopes.length / 2)]! : 0;
  const rows: Row[] = [];
  for (const ws of groups.values()) {
    ws.sort((p, q) => p.x - q.x);
    const ys = ws.map((w) => w.y + w.h / 2 - slope * (w.x + w.w / 2 - cx)).sort((p, q) => p - q);
    // Rebuild spacing: Courier is fixed width, so wide gaps between words mean column gaps.
    const charW = median(ws.map((w) => w.w / Math.max(1, w.text.length)));
    let text = "";
    let end = ws[0]!.x;
    for (const w of ws) {
      const gap = Math.max(1, Math.round((w.x - end) / charW));
      text += (text ? " ".repeat(gap) : "") + w.text;
      end = w.x + w.w;
    }
    rows.push({ y: ys[Math.floor(ys.length / 2)]!, text });
  }
  return rows.sort((p, q) => p.y - q.y);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 1;
};

export async function fromScan(docId: string, pngs: string[], cacheDir?: string): Promise<IngestedDoc> {
  const pages: Row[][] = [];
  for (const png of pngs) pages.push(ocrRows(parseTsv(await tesseractTsv(png, cacheDir))));
  return numberRows(docId, pages, "ocr");
}
