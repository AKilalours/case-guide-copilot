/**
 * pnpm eval [--split dev|holdout] [--config rules|rules+llm|both] [--limit N]
 *
 * Dev runs can be repeated freely. The held-out run is allowed once: it needs a clean git tree,
 * records the commit, and refuses to overwrite results/holdout.json (see docs/eval-plan.md).
 */
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CaseResult } from "@cgc/schema";
import { runCase } from "@cgc/extract";
import { DEFAULT_LLM } from "@cgc/extract";
import { aggregate, toMarkdown, type Report } from "./report.js";
import { scoreCase, type CaseScore } from "./score.js";
import { CACHE, DATA, ROOT, canonical, caseDir, splits, stressSplit, truth } from "./paths.js";

const args = process.argv.slice(2);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};
const split = (opt("--split") ?? "dev") as "dev" | "holdout" | "stress";
const once = split !== "dev";
const cfgArg = opt("--config") ?? "both";
const configs = (cfgArg === "both" ? ["rules", "rules+llm"] : [cfgArg]) as CaseResult["config"][];
const RESULTS = join(ROOT, "results");
const HOLDOUT = join(RESULTS, `${split}.json`);
const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();

if (once) {
  if (existsSync(HOLDOUT)) {
    console.error(`results/${split}.json already exists. The ${split} set is scored once.`);
    console.error("A rerun is only allowed for a bug in the eval script: see docs/eval-plan.md.");
    process.exit(1);
  }
  if (git("status", "--porcelain")) {
    console.error("Commit all changes first: the held-out result must name the exact code that produced it.");
    process.exit(1);
  }
  if (opt("--limit") || cfgArg !== "both") {
    console.error(`The ${split} run scores all cases with both configurations, once.`);
    process.exit(1);
  }
}

const s = await splits();
let ids = split === "dev" ? s.dev : split === "holdout" ? s.holdout : (await stressSplit()).stress;
if (opt("--limit")) ids = ids.slice(0, Number(opt("--limit")));

const llm = { ...DEFAULT_LLM, cacheDir: join(DATA, ".llm-cache") };
const reports: Record<string, Report> = {};
const perCase: Record<string, CaseScore[]> = {};
const t0 = Date.now();
for (const config of configs) {
  const scores: CaseScore[] = [];
  let calls = 0;
  for (const id of ids) {
    const result = await runCase(caseDir(id), { config, ocrCacheDir: CACHE, llm });
    calls += result.llmCalls;
    const t = await truth(id);
    const canon: Record<string, string[]> = {};
    for (const d of t.documents) canon[d.docId] = await canonical(id, d.docId);
    scores.push(scoreCase(t, result, canon));
  }
  reports[config] = aggregate(scores);
  perCase[config] = scores;
  console.error(`${config}: ${ids.length} cases, ${calls} model calls`);
}

const meta = {
  split,
  cases: ids,
  commit: git("rev-parse", "HEAD"),
  dirty: git("status", "--porcelain") !== "",
  ranAt: new Date().toISOString(),
  seconds: Math.round((Date.now() - t0) / 1000),
  model: configs.includes("rules+llm") ? DEFAULT_LLM.model : null,
  tesseract: execFileSync("tesseract", ["--version"], { encoding: "utf8" }).split("\n")[0],
  generatorManifest: JSON.parse(await readFile(join(ROOT, "data", "manifest.json"), "utf8")).generatorVersion,
};
const md = toMarkdown(`${{ dev: "Dev", holdout: "Held-out", stress: "Stress (new layouts, fax noise)" }[split]} results`, reports);
await mkdir(RESULTS, { recursive: true });
const out = { meta, reports, perCase };
if (once) {
  await writeFile(HOLDOUT, JSON.stringify(out, null, 2) + "\n", { flag: "wx" });
  await writeFile(join(RESULTS, `${split}.md`), md + "\n");
  await appendFile(join(RESULTS, `${split}-runs.log`), `${meta.ranAt} commit ${meta.commit} configs ${configs.join(",")} cases ${ids.length}\n`);
} else {
  await writeFile(join(RESULTS, "dev.json"), JSON.stringify(out, null, 2) + "\n");
  await writeFile(join(RESULTS, "dev.md"), md + "\n");
}
console.log(md);
