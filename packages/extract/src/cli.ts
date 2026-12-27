import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCase } from "./pipeline.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const args = process.argv.slice(2);
const caseId = args.find((a) => !a.startsWith("--"));
if (!caseId) {
  console.error("usage: pnpm extract <caseId> [--llm] [--json out.json]");
  process.exit(2);
}
const data = join(ROOT, "data", "generated");
const r = await runCase(join(data, "cases", caseId), {
  config: args.includes("--llm") ? "rules+llm" : "rules",
  ocrCacheDir: join(data, ".ocr-cache"),
  llm: { model: process.env.CGC_OLLAMA_MODEL ?? "qwen2.5:7b", host: process.env.CGC_OLLAMA_HOST ?? "http://127.0.0.1:11434", cacheDir: join(data, ".llm-cache") },
});
const jsonAt = args.indexOf("--json");
if (jsonAt >= 0) await writeFile(args[jsonAt + 1]!, JSON.stringify(r, null, 2) + "\n");

const $ = (c: number | null) => (c === null ? "-" : `$${(c / 100).toFixed(2)}`);
console.log(`${r.caseId}  chronology (${r.config})`);
for (const e of r.chronology)
  console.log(
    `${e.date}  ${e.provider.padEnd(28)} ${e.diagnoses.map((d) => d.code).join(",").padEnd(28)} ${e.procedures.map((p) => p.code).join(",").padEnd(18)} ${$(e.costCents).padStart(10)}  [${e.docId} p${e.dateCite.page} l${e.dateCite.line}]`,
  );
console.log(`\nGaps: ${r.flags.gaps.map((g) => `${g.from} -> ${g.to} (${g.days} days)`).join("; ") || "none"}`);
console.log(`Pre-existing: ${r.flags.preExisting.map((p) => `${p.code} ${p.description} [${p.cite.docId} p${p.cite.page} l${p.cite.line}]`).join("; ") || "none"}`);
console.log(`Contradictions: ${r.flags.contradictions.map((c) => `${c.kind}: "${c.a.value}" [${c.a.cite.docId}] vs "${c.b.value}" [${c.b.cite.docId}]`).join("; ") || "none"}`);
console.log(`Total medical specials: ${$(r.flags.specialsTotalCents)}${r.flags.specialsNote ? `  (${r.flags.specialsNote})` : ""}`);
console.log(`Citations checked: ${r.emitted.length}, held: ${r.emitted.filter((e) => e.grounded).length}, dropped items: ${r.dropped.length}, model calls: ${r.llmCalls}`);
