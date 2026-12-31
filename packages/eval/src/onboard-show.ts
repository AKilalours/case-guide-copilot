/**
 * pnpm onboard:show <family>   prints the family's onboarding sample (case 1), document by document.
 * It refuses scored cases: scored cases are not opened during onboarding (docs/eval-plan-layouts.md).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { LAYOUTS, layoutSplit } from "./paths.js";

const family = process.argv[2];
const split = await layoutSplit();
const f = split.families.find((x) => x.family === family);
if (!f) {
  console.error(`usage: pnpm onboard:show <${split.families.map((x) => x.family).join("|")}>`);
  process.exit(2);
}
const truth = JSON.parse(await readFile(join(LAYOUTS, "truth", `${f.onboarding}.json`), "utf8")) as { documents: { docId: string; type: string; format: string }[] };
for (const d of truth.documents) {
  const text = await readFile(join(LAYOUTS, "truth", f.onboarding, "canonical", `${d.docId}.txt`), "utf8");
  console.log(`===== ${f.onboarding} ${d.docId} (${d.type}, ${d.format})`);
  console.log(text.split("\n").filter((l) => l.trim()).join("\n"));
}
