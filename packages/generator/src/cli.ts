import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SEED, generateAll } from "./generate.js";
import { buildManifest, writeDataset, type Manifest } from "./io.js";
import { summarize } from "./summary.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const MANIFEST = join(ROOT, "data", "manifest.json");
const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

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
