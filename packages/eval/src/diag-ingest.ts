/**
 * Ingest diagnostic: does each ingested line land on the right canonical page and line?
 * Runs on dev (default) or on the stress set after it has been scored (--split stress). Never on held-out.
 */
import { PAGE_LINES } from "@cgc/schema";
import { ingest, loadCase } from "@cgc/extract";
import { CACHE, canonical, caseDir, splits, stressSplit } from "./paths.js";

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
function sim(a: string, b: string): number {
  const A = new Set(norm(a).split(" ")), B = new Set(norm(b).split(" "));
  const inter = [...A].filter((x) => B.has(x)).length;
  return inter / Math.max(A.size, B.size, 1);
}

const s = await splits();
const stress = process.argv.includes("--split") && process.argv[process.argv.indexOf("--split") + 1] === "stress";
if (process.argv.includes("holdout")) throw new Error("The ingest diagnostic never runs on held-out cases.");
const ids = stress ? (await stressSplit()).stress : process.argv.includes("--all-dev") ? s.dev : s.dev.slice(0, 10);
const stats: Record<string, { lines: number; placed: number; offByOne: number; docs: number }> = {};
for (const id of ids) {
  const input = await loadCase(caseDir(id));
  for (const d of input.documents) {
    const doc = await ingest(caseDir(id), d, CACHE);
    const canon = await canonical(id, d.docId);
    const st = (stats[doc.source] ??= { lines: 0, placed: 0, offByOne: 0, docs: 0 });
    st.docs++;
    for (const l of doc.lines) {
      const at = (p: number, n: number) => canon[(p - 1) * PAGE_LINES + n - 1] ?? "";
      st.lines++;
      if (sim(l.text, at(l.page, l.line)) >= 0.5) st.placed++;
      else if (sim(l.text, at(l.page, l.line - 1)) >= 0.5 || sim(l.text, at(l.page, l.line + 1)) >= 0.5) st.offByOne++;
    }
  }
}
for (const [k, v] of Object.entries(stats))
  console.log(`${stress ? "stress " : "dev    "}${k.padEnd(9)} docs ${v.docs}  lines ${v.lines}  on right line ${(v.placed / v.lines * 100).toFixed(1)}%  off by one ${(v.offByOne / v.lines * 100).toFixed(1)}%`);
