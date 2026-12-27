import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CaseTruth, Splits } from "@cgc/schema";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const DATA = join(ROOT, "data", "generated");
export const CACHE = join(DATA, ".ocr-cache");
export const caseDir = (id: string) => join(DATA, "cases", id);

export async function splits(): Promise<Splits> {
  return Splits.parse(JSON.parse(await readFile(join(DATA, "splits.json"), "utf8")));
}
export async function truth(id: string): Promise<CaseTruth> {
  return CaseTruth.parse(JSON.parse(await readFile(join(DATA, "truth", `${id}.json`), "utf8")));
}
export async function canonical(id: string, docId: string): Promise<string[]> {
  return (await readFile(join(DATA, "truth", id, "canonical", `${docId}.txt`), "utf8")).replace(/\n$/, "").split("\n");
}
