import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CaseTruth, LayoutSplit, Splits, StressSplit } from "@cgc/schema";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const DATA = join(ROOT, "data", "generated");
export const CACHE = join(DATA, ".ocr-cache");
export const STRESS = join(ROOT, "data", "generated-stress");
/** The unseen-layout evaluation set. CGC_LAYOUTS_DIR points practice runs at a set built from another seed. */
export const LAYOUTS_EVAL = join(ROOT, "data", "generated-layouts");
export const LAYOUTS = process.env.CGC_LAYOUTS_DIR ? resolve(process.env.CGC_LAYOUTS_DIR) : LAYOUTS_EVAL;
/** Stress cases (ST-...) and unseen-layout cases (NL-...) live in their own folders; the rest in data/generated. */
const base = (id: string) => (id.startsWith("ST-") ? STRESS : id.startsWith("NL-") ? LAYOUTS : DATA);
export const caseDir = (id: string) => join(base(id), "cases", id);

export async function stressSplit(): Promise<StressSplit> {
  return StressSplit.parse(JSON.parse(await readFile(join(STRESS, "splits.json"), "utf8")));
}

export async function splits(): Promise<Splits> {
  return Splits.parse(JSON.parse(await readFile(join(DATA, "splits.json"), "utf8")));
}
export async function truth(id: string): Promise<CaseTruth> {
  return CaseTruth.parse(JSON.parse(await readFile(join(base(id), "truth", `${id}.json`), "utf8")));
}
export async function canonical(id: string, docId: string): Promise<string[]> {
  return (await readFile(join(base(id), "truth", id, "canonical", `${docId}.txt`), "utf8")).replace(/\n$/, "").split("\n");
}

export async function layoutSplit(): Promise<LayoutSplit> {
  return LayoutSplit.parse(JSON.parse(await readFile(join(LAYOUTS, "splits.json"), "utf8")));
}
