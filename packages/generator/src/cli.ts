import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SEED, generateAll, generateLayoutSet, generateStress } from "./generate.js";
import { buildLayoutManifest, buildManifest, buildStressManifest, writeDataset, writeLayouts, writeStress, type Manifest } from "./io.js";
import { summarize } from "./summary.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const MANIFEST = join(ROOT, "data", "manifest.json");
const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

if (flag("--layouts")) {
  // Unseen-layout evaluation set: the seed must be given explicitly (docs/eval-plan-layouts.md).
  const raw = opt("--seed");
  if (raw === undefined || !/^-?\d+$/.test(raw)) {
    console.error("--layouts needs --seed <integer>. The evaluation seed is given by the project owner after the code freeze.");
    process.exit(2);
  }
  const ld = generateLayoutSet(Number(raw));
  const outL = resolve(opt("--out") ?? join(ROOT, "data", "generated-layouts"));
  if (flag("--write-manifest")) await writeFile(join(ROOT, "data", "layouts-manifest.json"), JSON.stringify(buildLayoutManifest(ld), null, 2) + "\n");
  await writeLayouts(outL, ld, !flag("--no-render"));
  const docs = ld.cases.flatMap((c) => c.truth.documents);
  console.log(`layouts: seed ${ld.seed}, ${ld.cases.length} cases in ${ld.specs.length} families, ${docs.length} documents, ${ld.fax.size} fax cases -> ${outL}`);
  process.exit(0);
}

if (flag("--stress")) {
  const STRESS_MANIFEST = join(ROOT, "data", "stress-manifest.json");
  const sd = generateStress();
  const m = buildStressManifest(sd);
  if (flag("--write-manifest")) await writeFile(STRESS_MANIFEST, JSON.stringify(m, null, 2) + "\n");
  else {
    const committed = await readFile(STRESS_MANIFEST, "utf8").catch(() => "null");
    if (committed !== "null" && committed !== JSON.stringify(m, null, 2) + "\n") {
      console.error("Stress data differs from data/stress-manifest.json.");
      process.exit(1);
    }
  }
  const outS = resolve(opt("--out") ?? join(ROOT, "data", "generated-stress"));
  if (!flag("--manifest-only")) await writeStress(outS, sd, !flag("--no-render"));
  const docs = sd.cases.flatMap((c) => c.truth.documents);
  console.log(`stress: ${sd.cases.length} cases, ${docs.length} documents (text ${docs.filter((d) => d.format === "text").length}, pdf ${docs.filter((d) => d.format === "pdf").length}, scan ${docs.filter((d) => d.format === "scan").length}), layouts q=${sd.cases.filter((c) => c.truth.layout === "q").length} r=${sd.cases.filter((c) => c.truth.layout === "r").length}, gaps ${sd.cases.filter((c) => c.truth.treatmentGaps.length).length}, pre-existing ${sd.cases.filter((c) => c.truth.preExisting.length).length}, contradictions ${sd.cases.reduce((a, c) => a + c.truth.contradictions.length, 0)} -> ${outS}`);
  process.exit(0);
}

const seed = Number(opt("--seed") ?? DEFAULT_SEED);
const out = resolve(opt("--out") ?? join(ROOT, "data", "generated"));
const t0 = Date.now();
const ds = generateAll(seed);
const manifest = buildManifest(ds);

if (flag("--write-manifest")) {
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`wrote ${MANIFEST}`);
} else if (seed === DEFAULT_SEED) {
  const committed = JSON.parse(await readFile(MANIFEST, "utf8").catch(() => "null")) as Manifest | null;
  if (committed && JSON.stringify(committed) !== JSON.stringify(manifest)) {
    console.error("Generated data differs from data/manifest.json. The held-out set would change.");
    console.error("If this change is intended, rerun with --write-manifest and record it in the README.");
    process.exit(1);
  }
}

if (!flag("--manifest-only")) {
  await writeDataset(out, ds, !flag("--no-render"));
  console.log(`wrote ${ds.cases.length} cases to ${out} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(summarize(ds));
