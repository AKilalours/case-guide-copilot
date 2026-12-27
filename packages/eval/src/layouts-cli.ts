/**
 * Unseen-layout evaluation (docs/eval-plan-layouts.md).
 *
 *   pnpm eval:layouts                     the evaluation: once, all three configurations, 20 scored cases
 *   pnpm eval:layouts --practice <dir>    a practice set built from another seed; repeatable
 *         [--config option1|option2|combined] [--profiles <dir>] [--family A] [--all]
 *
 * The evaluation refuses to run twice, with uncommitted changes, or if anything outside profiles/,
 * results/ and data/layouts-manifest.json changed since the git tag layouts-freeze.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DEFAULT_LLM, runCase, type Config } from "@cgc/extract";
import type { CaseResult } from "@cgc/schema";
import { aggregate, type Report } from "./report.js";
import { scoreCase, type CaseScore } from "./score.js";
import { CACHE, DATA, LAYOUTS, LAYOUTS_EVAL, ROOT, canonical, caseDir, layoutSplit, truth } from "./paths.js";

const args = process.argv.slice(2);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};
const practice = args.includes("--practice");
const RESULTS = join(ROOT, "results");
const OUT = join(RESULTS, "layouts.json");
const FREEZE_TAG = "layouts-freeze";
const ALLOWED_AFTER_FREEZE = [/^profiles\//, /^results\//, /^data\/layouts-manifest\.json$/];
const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const fail = (msg: string) => {
  console.error(msg);
  process.exit(1);
};

if (practice) {
  if (resolve(LAYOUTS) === resolve(LAYOUTS_EVAL)) fail("--practice needs CGC_LAYOUTS_DIR set to a set built from another seed, not data/generated-layouts.");
} else {
  if (process.env.CGC_LAYOUTS_DIR) fail("The evaluation reads data/generated-layouts only: unset CGC_LAYOUTS_DIR.");
  if (existsSync(OUT)) fail("results/layouts.json already exists. The unseen-layout set is scored once.");
  if (git("status", "--porcelain")) fail("Commit all changes first: the result must name the exact code and profiles that produced it.");
  if (opt("--config") || opt("--profiles") || opt("--family") || args.includes("--all")) fail("The evaluation scores all three configurations on the 20 scored cases with profiles/, once.");
  let changed: string[];
  try {
    changed = git("diff", "--name-only", FREEZE_TAG, "HEAD").split("\n").filter(Boolean);
  } catch {
    fail(`Git tag ${FREEZE_TAG} not found: the code freeze must be tagged before the evaluation.`);
    changed = [];
  }
  const outside = changed.filter((f) => !ALLOWED_AFTER_FREEZE.some((re) => re.test(f)));
  if (outside.length) fail(`Changed since the code freeze outside profiles/ and results/:\n  ${outside.join("\n  ")}`);
}

const split = await layoutSplit();
if (!practice) {
  const manifestFile = join(ROOT, "data", "layouts-manifest.json");
  if (!existsSync(manifestFile)) fail("data/layouts-manifest.json is missing: generate the set with --write-manifest and commit it.");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8")) as { seed: number; families: unknown };
  if (manifest.seed !== split.seed || JSON.stringify(manifest.families) !== JSON.stringify(split.families))
    fail("data/generated-layouts does not match the committed data/layouts-manifest.json.");
}
const configs = (opt("--config") ? [opt("--config")] : ["option1", "option2", "combined"]) as Config[];
const profilesDir = resolve(opt("--profiles") ?? join(ROOT, "profiles"));
const faxIds = new Set(split.families.flatMap((f) => f.fax));
const scored = split.families.flatMap((f) => f.scored);
let ids = args.includes("--all") ? split.families.flatMap((f) => [f.onboarding, ...f.scored]) : scored;
if (opt("--family")) ids = ids.filter((id) => id.startsWith(`NL-${opt("--family")}`));
const halves = { "text/PDF": ids.filter((id) => !faxIds.has(id)), fax: ids.filter((id) => faxIds.has(id)) };
const ocrCache = practice ? join(LAYOUTS, ".ocr-cache") : join(LAYOUTS_EVAL, ".ocr-cache");
const llm = { ...DEFAULT_LLM, cacheDir: join(DATA, ".llm-cache") };

type Half = keyof typeof halves;
const reports: Record<string, Record<Half, Report>> = {};
const perCase: Record<string, CaseScore[]> = {};
const readers: Record<string, Record<string, number>> = {};
const calls: Record<string, number> = {};
const t0 = Date.now();
for (const config of configs) {
  const scores = new Map<string, CaseScore>();
  readers[config] = {};
  calls[config] = 0;
  for (const id of ids) {
    const r: CaseResult = await runCase(caseDir(id), { config, ocrCacheDir: ocrCache, llm, profilesDir });
    calls[config] += r.llmCalls;
    for (const how of Object.values(r.readBy ?? {})) {
      const k = how.startsWith("profile:") ? "profile" : how;
      readers[config]![k] = (readers[config]![k] ?? 0) + 1;
    }
    const t = await truth(id);
    const canon: Record<string, string[]> = {};
    for (const d of t.documents) canon[d.docId] = await canonical(id, d.docId);
    scores.set(id, scoreCase(t, r, canon));
    process.stderr.write(".");
  }
  perCase[config] = [...scores.values()];
  reports[config] = Object.fromEntries(Object.entries(halves).map(([h, hs]) => [h, aggregate(hs.map((id) => scores.get(id)!))])) as Record<Half, Report>;
  console.error(`\n${config}: ${ids.length} cases, ${calls[config]} model calls, documents read by ${JSON.stringify(readers[config])}`);
}

// ---- targets, exactly as pre-registered (text/PDF half only) --------------------------------------
const RECALL = ["encounter.recall", "diagnosis.recall", "procedure.recall", "bill_line.recall"];
const PRECISION = ["encounter.precision", "diagnosis.precision", "procedure.precision", "bill_line.precision"];
function target(config: string, metric: string): number | undefined {
  if (RECALL.includes(metric)) return config === "option1" ? 0.9 : config === "option2" ? 0.6 : undefined;
  if (PRECISION.includes(metric)) return 0.95;
  if (metric === "citation.validity") return 0.98;
  if (metric === "assignment.accuracy") return 0.95;
  return undefined;
}

const ROWS: [string, string][] = [
  ["encounter.recall", "Visits found (recall)"],
  ["encounter.precision", "Visits found (precision)"],
  ["diagnosis.recall", "ICD-10 codes (recall)"],
  ["diagnosis.precision", "ICD-10 codes (precision)"],
  ["procedure.recall", "CPT codes (recall)"],
  ["procedure.precision", "CPT codes (precision)"],
  ["bill_line.recall", "Bill lines (recall)"],
  ["bill_line.precision", "Bill lines (precision)"],
  ["citation.validity", "Citations valid"],
  ["assignment.accuracy", "Code on the right visit"],
  ["provider.accuracy", "Provider correct"],
  ["gap.recall", "Treatment gaps found"],
  ["pre_existing.recall", "Pre-existing conditions found"],
  ["contradiction.recall", "Contradictions found"],
];
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");
function cell(config: string, half: Half, metric: string): string {
  const e = reports[config]![half].metrics[metric]!;
  if (!Number.isFinite(e.value)) return e.n === 0 ? "n/a (nothing to score)" : "n/a";
  const counted = e.method === "wilson" ? ` (${Math.round(e.value * e.n)}/${e.n})` : "";
  const t = half === "text/PDF" ? target(config, metric) : undefined;
  const mark = t === undefined ? "" : e.value >= t ? " ✓" : " ✗";
  return `${f3(e.value)}${counted} [${f3(e.ci[0])}-${f3(e.ci[1])}]${mark}`;
}
const tgt = (metric: string) =>
  configs.map((c) => {
    const t = target(c, metric);
    return t === undefined ? "-" : `≥ ${t.toFixed(2)}`;
  }).join(" / ");

const md: string[] = [`### Unseen layouts: ${practice ? `practice set (${LAYOUTS})` : "evaluation set, scored once"}`, ""];
for (const half of Object.keys(halves) as Half[]) {
  md.push(`#### ${half} half (${halves[half].length} cases)${half === "fax" ? ": reported, no targets" : ""}`, "");
  md.push(`| Metric | Target (${configs.join(" / ")}) | ${configs.join(" | ")} |`, `|---|---|${configs.map(() => "---|").join("")}`);
  for (const [k, label] of ROWS) md.push(`| ${label} | ${half === "fax" ? "-" : tgt(k)} | ${configs.map((c) => cell(c, half, k)).join(" | ")} |`);
  md.push(
    `| Specials exact to the cent | - | ${configs.map((c) => `${reports[c]![half].specials.exact}/${halves[half].length}`).join(" | ")} |`,
    `| Specials median abs error | - | ${configs.map((c) => `$${(reports[c]![half].specials.medianErrorCents / 100).toFixed(2)}`).join(" | ")} |`,
    "",
  );
}
md.push(`Documents read by: ${configs.map((c) => `${c} ${JSON.stringify(readers[c])}`).join("; ")}. Model calls: ${configs.map((c) => `${c} ${calls[c]}`).join(", ")}.`);
md.push("Brackets: 95% CI (case-level bootstrap; Wilson where a count is shown). ✓/✗ against the pre-registered target (text/PDF half only). Combined has no recall target.");

const onboardingFile = join(RESULTS, "onboarding-times.json");
if (!practice && existsSync(onboardingFile)) {
  const times = JSON.parse(await readFile(onboardingFile, "utf8")) as Record<string, { minutes?: number }>;
  md.push("", "Onboarding time per source (AI-assisted, wall clock, target ≤ 120 minutes): " + Object.entries(times).map(([f, t]) => `${f} ${t.minutes?.toFixed(1) ?? "?"} min${t.minutes !== undefined ? (t.minutes <= 120 ? " ✓" : " ✗") : ""}`).join(", "));
}
const text = md.join("\n");
const meta = {
  practice,
  set: LAYOUTS,
  seed: split.seed,
  cases: ids,
  halves,
  commit: git("rev-parse", "HEAD"),
  freezeCommit: practice ? null : git("rev-list", "-n", "1", FREEZE_TAG),
  dirty: git("status", "--porcelain") !== "",
  ranAt: new Date().toISOString(),
  seconds: Math.round((Date.now() - t0) / 1000),
  model: DEFAULT_LLM.model,
};
if (practice) {
  const out = opt("--out");
  if (out) await writeFile(out, JSON.stringify({ meta, reports, perCase, readers, calls }, null, 2) + "\n");
} else {
  await mkdir(RESULTS, { recursive: true });
  await writeFile(OUT, JSON.stringify({ meta, reports, perCase, readers, calls }, null, 2) + "\n", { flag: "wx" });
  await writeFile(join(RESULTS, "layouts.md"), text + "\n");
  await appendFile(join(RESULTS, "layouts-runs.log"), `${meta.ranAt} commit ${meta.commit} freeze ${meta.freezeCommit} seed ${meta.seed} cases ${ids.length}\n`);
}
console.log(text);
