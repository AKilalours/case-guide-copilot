import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Dataset, LayoutDataset, StressDataset } from "./generate.js";
import type { GeneratedCase } from "./case.js";
import { renderPdf, renderScanPages, renderScanPdf, type Noise } from "./render.js";

export const GENERATOR_VERSION = "1.0.0";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Hash of everything that defines a case: its truth and the canonical text of each document. */
export function caseHash(c: GeneratedCase): string {
  const parts = [JSON.stringify(c.truth), ...Object.keys(c.texts).sort().map((k) => `${k}\n${c.texts[k]}`)];
  return sha(parts.join("\n\u0000\n"));
}

export interface Manifest {
  generatorVersion: string;
  seed: number;
  splits: { dev: string[]; holdout: string[] };
  cases: Record<string, string>;
}

export function buildManifest(ds: Dataset): Manifest {
  return {
    generatorVersion: GENERATOR_VERSION,
    seed: ds.seed,
    splits: { dev: ds.splits.dev, holdout: ds.splits.holdout },
    cases: Object.fromEntries(ds.cases.map((c) => [c.truth.caseId, caseHash(c)])),
  };
}

/**
 * Layout under outDir:
 *   cases/<id>/case.json          what the pipeline may see: case id and document file list only
 *   cases/<id>/docs/...           the documents in their delivered format
 *   truth/<id>.json               ground truth (never read by the pipeline)
 *   truth/<id>/canonical/<doc>.txt canonical text, the reference for citation checks
 *   splits.json
 */
export async function writeCase(outDir: string, c: GeneratedCase, render: boolean, noise: Noise = "scan"): Promise<void> {
  const id = c.truth.caseId;
  const caseDir = join(outDir, "cases", id);
  const canon = join(outDir, "truth", id, "canonical");
  await mkdir(join(caseDir, "docs"), { recursive: true });
  await mkdir(canon, { recursive: true });
  await writeFile(join(outDir, "truth", `${id}.json`), JSON.stringify(c.truth, null, 2) + "\n");
  await writeFile(
    join(caseDir, "case.json"),
    JSON.stringify({ caseId: id, documents: c.truth.documents.map((d) => ({ docId: d.docId, files: d.files })) }, null, 2) + "\n",
  );
  for (const d of c.truth.documents) {
    const text = c.texts[d.docId]!;
    await writeFile(join(canon, `${d.docId}.txt`), text);
    if (d.format === "text") await writeFile(join(caseDir, "docs", `${d.docId}.txt`), text);
    else if (!render) continue;
    else if (d.format === "pdf") await writeFile(join(caseDir, "docs", `${d.docId}.pdf`), await renderPdf(text));
    else {
      const seed = parseInt(sha(`${id}/${d.docId}`).slice(0, 8), 16);
      const imgs = renderScanPages(text, seed, noise);
      for (const [i, img] of imgs.entries()) await writeFile(join(caseDir, "docs", `${d.docId}-p${i + 1}.png`), img);
      await writeFile(join(caseDir, "docs", `${d.docId}.pdf`), await renderScanPdf(imgs));
    }
  }
}

export async function writeDataset(outDir: string, ds: Dataset, render: boolean): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "splits.json"), JSON.stringify(ds.splits, null, 2) + "\n");
  for (const c of ds.cases) await writeCase(outDir, c, render);
}

export async function writeStress(outDir: string, ds: StressDataset, render: boolean): Promise<void> {
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "splits.json"), JSON.stringify(ds.splits, null, 2) + "\n");
  for (const c of ds.cases) await writeCase(outDir, c, render, "fax");
}

export function buildStressManifest(ds: StressDataset) {
  return {
    generatorVersion: GENERATOR_VERSION,
    seed: ds.seed,
    stress: ds.splits.stress,
    cases: Object.fromEntries(ds.cases.map((c) => [c.truth.caseId, caseHash(c)])),
  };
}

/** Writes the unseen-layout set. Layout specs go under truth/: onboarding sees sample documents, not specs. */
export async function writeLayouts(outDir: string, ds: LayoutDataset, render: boolean): Promise<void> {
  await mkdir(join(outDir, "truth"), { recursive: true });
  await writeFile(join(outDir, "splits.json"), JSON.stringify(ds.splits, null, 2) + "\n");
  await writeFile(join(outDir, "truth", "layout-specs.json"), JSON.stringify(ds.specs, null, 2) + "\n");
  for (const c of ds.cases) await writeCase(outDir, c, render, ds.fax.has(c.truth.caseId) ? "fax" : "scan");
}

export function buildLayoutManifest(ds: LayoutDataset) {
  return {
    generatorVersion: GENERATOR_VERSION,
    seed: ds.seed,
    families: ds.splits.families,
    cases: Object.fromEntries(ds.cases.map((c) => [c.truth.caseId, caseHash(c)])),
  };
}
