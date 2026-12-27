/**
 * pnpm results:compare [a.json label] [b.json label] ...
 * Side-by-side table from committed result files. Reads results only; runs nothing.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Report } from "./report.js";
import { ROOT } from "./paths.js";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const pairs: [string, string][] = [];
for (let i = 0; i < args.length; i += 2) pairs.push([args[i]!, args[i + 1]!]);
if (!pairs.length) pairs.push(["results/dev.json", "Dev (40, used for building)"], ["results/holdout.json", "Held-out (20, scored once)"]);
const config = process.env.CGC_CONFIG ?? "rules";

const files = await Promise.all(pairs.map(async ([f]) => JSON.parse(await readFile(join(ROOT, f), "utf8")) as { meta: { commit: string; ranAt: string; dirty: boolean }; reports: Record<string, Report> }));
const reps = files.map((f) => f.reports[config]!);
const KEYS: [string, string][] = [
  ["encounter.recall", "Visits found (recall)"],
  ["encounter.precision", "Visits found (precision)"],
  ["provider.accuracy", "Provider correct"],
  ["diagnosis.recall", "ICD-10 codes (recall)"],
  ["diagnosis.precision", "ICD-10 codes (precision)"],
  ["procedure.recall", "CPT codes (recall)"],
  ["procedure.precision", "CPT codes (precision)"],
  ["bill_line.recall", "Bill lines (recall)"],
  ["bill_line.precision", "Bill lines (precision)"],
  ["citation.validity", "Citations valid"],
  ["gap.recall", "Treatment gaps found"],
  ["pre_existing.recall", "Pre-existing conditions found"],
  ["contradiction.recall", "Contradictions found"],
];
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");
const delta = process.argv.includes("--delta") && reps.length === 2;
const lines = [
  `| Metric | Target | ${pairs.map(([, l]) => l).join(" | ")} |${delta ? " Change |" : ""}`,
  `|---|---|${pairs.map(() => "---|").join("")}${delta ? "---|" : ""}`,
];
for (const [k, label] of KEYS) {
  const t = reps[0]!.targets[k]?.target.replace(">= ", "≥ ") ?? "";
  const cells = reps.map((r) => {
    const e = r.metrics[k];
    if (!e) return "n/a";
    if (!Number.isFinite(e.value)) return "n/a (nothing extracted)";
    const met = r.targets[k] ? (r.targets[k]!.met ? "" : " ✗") : "";
    const frac = e.method === "wilson" ? ` (${Math.round(e.value * e.n)}/${e.n})` : "";
    return `${f3(e.value)}${frac} [${f3(e.ci[0])}-${f3(e.ci[1])}]${met}`;
  });
  const num = (v: number | null) => (v === null ? NaN : v); // JSON stores NaN (nothing extracted) as null
  const d = delta ? num(reps[1]!.metrics[k]!.value) - num(reps[0]!.metrics[k]!.value) : NaN;
  lines.push(`| ${label} | ${t} | ${cells.join(" | ")} |${delta ? ` ${Number.isFinite(d) ? (d > 0 ? "+" : "") + d.toFixed(3) : "n/a"} |` : ""}`);
}
lines.push(`| Specials exact to the cent | | ${reps.map((r) => `${r.specials.exact}/${r.cases} [${f3(r.specials.exactShare.ci[0])}-${f3(r.specials.exactShare.ci[1])}]`).join(" | ")} |${delta ? ` ${(reps[1]!.specials.exactShare.value - reps[0]!.specials.exactShare.value).toFixed(3)} |` : ""}`);
lines.push(`| Specials median abs error | $0.00 | ${reps.map((r) => `$${(r.specials.medianErrorCents / 100).toFixed(2)}`).join(" | ")} |${delta ? ` +$${((reps[1]!.specials.medianErrorCents - reps[0]!.specials.medianErrorCents) / 100).toFixed(2)} |` : ""}`);
console.log(lines.join("\n"));
console.log(`\nConfiguration: ${config}. Brackets: 95% CI (case-level bootstrap; Wilson where a count is shown). ✗ = pre-registered target missed.`);
console.log(`Sources: ${pairs.map(([f], i) => `${f} (${files[i]!.meta.dirty ? "uncommitted changes on top of " : ""}commit ${files[i]!.meta.commit.slice(0, 7)})`).join("; ")}.`);
