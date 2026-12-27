/**
 * pnpm eval:regression [--profiles <dir>]
 *
 * Dev regression check (docs/eval-plan-layouts.md): the unseen-layout configurations on the 40 dev cases
 * (original layouts), against PR B's committed results/dev.json. option1 is compared with rules, option2
 * and combined with rules+llm. Passes if no pre-registered metric drops by more than 0.01.
 */
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DEFAULT_LLM, runCase, type Config } from "@cgc/extract";
import { aggregate, type Report } from "./report.js";
import { scoreCase, type CaseScore } from "./score.js";
import { CACHE, DATA, ROOT, canonical, caseDir, splits, truth } from "./paths.js";

const args = process.argv.slice(2);
const pi = args.indexOf("--profiles");
const profilesDir = resolve(pi >= 0 ? args[pi + 1]! : join(ROOT, "profiles"));
const label = args.includes("--after-onboarding") ? "after onboarding" : "before the seed";
const base = JSON.parse(await readFile(join(ROOT, "results", "dev.json"), "utf8")) as { meta: { commit: string }; reports: Record<string, Report> };
const PAIRS: [Config, string][] = [["option1", "rules"], ["option2", "rules+llm"], ["combined", "rules+llm"]];
/** Pre-registered PR B metrics (docs/eval-plan.md). Higher is better for all of them. */
const METRICS = [
  "encounter.recall", "encounter.precision", "provider.accuracy",
  "diagnosis.recall", "diagnosis.precision", "procedure.recall", "procedure.precision",
  "bill_line.recall", "bill_line.precision", "citation.validity",
  "gap.recall", "pre_existing.recall", "contradiction.recall",
];
const ids = (await splits()).dev;
const llm = { ...DEFAULT_LLM, cacheDir: join(DATA, ".llm-cache") };
const rows: { config: string; against: string; metric: string; before: number; after: number; change: number; ok: boolean }[] = [];
const readers: Record<string, Record<string, number>> = {};
for (const [config, against] of PAIRS) {
  const scores: CaseScore[] = [];
  readers[config] = {};
  for (const id of ids) {
    const r = await runCase(caseDir(id), { config, ocrCacheDir: CACHE, llm, profilesDir });
    for (const how of Object.values(r.readBy ?? {})) readers[config]![how.split(":")[0]!] = (readers[config]![how.split(":")[0]!] ?? 0) + 1;
    const t = await truth(id);
    const canon: Record<string, string[]> = {};
    for (const d of t.documents) canon[d.docId] = await canonical(id, d.docId);
    scores.push(scoreCase(t, r, canon));
  }
  const now = aggregate(scores);
  const was = base.reports[against]!;
  const add = (metric: string, before: number, after: number) => rows.push({ config, against, metric, before, after, change: after - before, ok: after - before >= -0.01 - 1e-12 });
  for (const m of METRICS) add(m, was.metrics[m]!.value, now.metrics[m]!.value);
  add("specials.exact_share", was.specials.exactShare.value, now.specials.exactShare.value);
  console.error(`${config}: documents read by ${JSON.stringify(readers[config])}`);
}
const pass = rows.every((r) => r.ok);
const f = (x: number) => x.toFixed(3);
const md = [
  `### Dev regression check (${label}): ${pass ? "PASS" : "FAIL"}`,
  "",
  `40 dev cases, original layouts. Baseline: results/dev.json (PR B, commit ${base.meta.commit.slice(0, 7)}). Rule: no metric drops by more than 0.01.`,
  "",
  "| Metric | " + PAIRS.map(([c, a]) => `${c} vs ${a}`).join(" | ") + " |",
  "|---|" + PAIRS.map(() => "---|").join(""),
  ...[...METRICS, "specials.exact_share"].map((m) => `| ${m} | ` + PAIRS.map(([c]) => {
    const r = rows.find((x) => x.config === c && x.metric === m)!;
    return `${f(r.before)} → ${f(r.after)} (${r.change >= 0 ? "+" : ""}${f(r.change)})${r.ok ? "" : " ✗"}`;
  }).join(" | ") + " |"),
  "",
  `Documents read by: ${PAIRS.map(([c]) => `${c} ${JSON.stringify(readers[c])}`).join("; ")}.`,
].join("\n");
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).trim() !== "";
const name = args.includes("--after-onboarding") ? "layouts-dev-regression-after-onboarding" : "layouts-dev-regression";
await writeFile(join(ROOT, "results", `${name}.json`), JSON.stringify({ commit, dirty, ranAt: new Date().toISOString(), pass, rows, readers }, null, 2) + "\n");
await writeFile(join(ROOT, "results", `${name}.md`), md + "\n");
console.log(md);
if (!pass) process.exitCode = 1;
