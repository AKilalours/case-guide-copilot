import { PAGE_LINES, type Citation } from "@cgc/schema";

export const MAX_LINE = 88;

/**
 * Accumulates the lines of one document and hands back the exact citation of each line written.
 * Pagination is fixed: PAGE_LINES lines per page, the same in text, PDF and scanned output.
 */
export class DocBuilder {
  readonly lines: string[] = [];
  constructor(
    readonly docId: string,
    private readonly rewrite: (line: string) => string = (l) => l,
  ) {}

  add(raw = ""): Citation {
    const text = this.rewrite(raw);
    if (text.length > MAX_LINE) throw new Error(`line too long in ${this.docId}: ${text}`);
    if (text.includes("\n")) throw new Error("newline inside a line");
    this.lines.push(text);
    const idx = this.lines.length - 1;
    return { docId: this.docId, page: Math.floor(idx / PAGE_LINES) + 1, line: (idx % PAGE_LINES) + 1 };
  }

  /** Word-wrapped paragraph. Never use for a fact that must be cited. */
  para(text: string, width = 80): void {
    let cur = "";
    for (const w of text.split(/\s+/)) {
      if (cur && cur.length + 1 + w.length > width) {
        this.add(cur);
        cur = w;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) this.add(cur);
  }

  /** Move to the top of the next page if fewer than n lines are left, so a block is not split. */
  keep(n: number): void {
    const used = this.lines.length % PAGE_LINES;
    if (used !== 0 && PAGE_LINES - used < n) while (this.lines.length % PAGE_LINES !== 0) this.lines.push("");
  }

  get pages(): number {
    return Math.max(1, Math.ceil(this.lines.length / PAGE_LINES));
  }

  text(): string {
    return this.lines.join("\n") + "\n";
  }
}

/** Left-pad or right-pad to a column width, for fixed-width tables. */
export const col = (s: string, w: number) => (s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length));
export const rcol = (s: string, w: number) => (s.length >= w ? s : " ".repeat(w - s.length) + s);
