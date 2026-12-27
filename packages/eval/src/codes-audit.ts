/**
 * pnpm codes:audit
 * Checks every ICD-10-CM code the frozen pipeline extracts (dev, held-out, stress; both configurations)
 * against the official CMS list. Report only: it changes no pipeline behaviour and no score.
 * The held-out and stress outputs are the same as in their scored runs (deterministic, cached OCR and
 * model answers).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runCase, DEFAULT_LLM } from "@cgc/extract";
import { validIcd } from "@cgc/extract/src/rules.js";
import { fetchIcd10cm, ICD10CM, isRealCode, loadIcd10cm } from "./icd10cm.js";
import { CACHE, DATA, ROOT, caseDir, splits, stressSplit, truth } from "./paths.js";

await fetchIcd10cm();
const real = await loadIcd10cm();
const s = await splits();
const sets: Record<string, string[]> = { dev: s.dev, holdout: s.holdout, stress: (await stressSplit()).stress };
const llm = { ...DEFAULT_LLM, cacheDir: join(DATA, ".llm-cache") };

interface Row { split: string; config: string; extracted: number; validFormat: number; realCodes: number; formatOkNotReal: number; realButNotPlanted: number; examples: string[] }
const rows: Row[] = [];
let truthTotal = 0, truthReal = 0;
const truthNotReal = new Set<string>();
for (const [split, ids] of Object.entries(sets)) {
  for (const config of ["rules", "rules+llm"] as const) {
    const r: Row = { split, config, extracted: 0, validFormat: 0, realCodes: 0, formatOkNotReal: 0, realButNotPlanted: 0, examples: [] };
    for (const id of ids) {
      const res = await runCase(caseDir(id), { config, ocrCacheDir: CACHE, llm });
      const t = await truth(id);
      const planted = new Set(t.encounters.flatMap((e) => e.diagnoses.map((d) => `${e.docId}|${e.date}|${d.code}`)).concat(t.preExisting.map((p) => `pre|${p.code}`)));
      if (config === "rules")
        for (const c of [...t.encounters.flatMap((e) => e.diagnoses.map((d) => d.code)), ...t.preExisting.map((p) => p.code)]) {
          truthTotal++;
          if (isRealCode(real, c)) truthReal++;
          else truthNotReal.add(c);
        }
      const found = [
        ...res.chronology.flatMap((e) => e.diagnoses.map((d) => ({ code: d.code, key: `${e.docId}|${e.date}|${d.code}`, where: `${id} ${d.cite.docId} p${d.cite.page} l${d.cite.line}` }))),
        ...res.flags.preExisting.map((p) => ({ code: p.code, key: `pre|${p.code}`, where: `${id} ${p.cite.docId} p${p.cite.page} l${p.cite.line}` })),
      ];
      for (const f of found) {
        r.extracted++;
        if (validIcd(f.code)) r.validFormat++;
        if (isRealCode(real, f.code)) {
          r.realCodes++;
          if (!planted.has(f.key)) r.realButNotPlanted++;
        } else if (validIcd(f.code)) {
          r.formatOkNotReal++;
          if (r.examples.length < 5) r.examples.push(`${f.code} (${f.where})`);
        }
      }
    }
    rows.push(r);
  }
}

const md = [
  `### ICD-10-CM check against the official CMS list (${ICD10CM.release}, ${real.size.toLocaleString("en-US")} billable codes)`,
  "",
  "| Split | Config | Codes extracted | Valid format | Real codes | **Valid format, not a real code** | Real code, not planted for that visit |",
  "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.split} | ${r.config} | ${r.extracted} | ${r.validFormat} | ${r.realCodes} | **${r.formatOkNotReal}** | ${r.realButNotPlanted} |`),
  "",
  `Planted (ground-truth) codes: ${truthReal} of ${truthTotal} are real billable codes${truthNotReal.size ? `; not found: ${[...truthNotReal].join(", ")}` : ""}.`,
  ...rows.filter((r) => r.examples.length).map((r) => `Examples, ${r.split} ${r.config}: ${r.examples.join("; ")}`),
].join("\n");
await mkdir(join(ROOT, "results"), { recursive: true });
await writeFile(join(ROOT, "results", "icd10-audit.json"), JSON.stringify({ release: ICD10CM.release, url: ICD10CM.url, sha256: ICD10CM.sha256, billableCodes: real.size, truth: { total: truthTotal, real: truthReal, notReal: [...truthNotReal] }, rows }, null, 2) + "\n");
await writeFile(join(ROOT, "results", "icd10-audit.md"), md + "\n");
console.log(md);
