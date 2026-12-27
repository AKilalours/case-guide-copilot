import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GeneratedCase } from "@cgc/generator/src/case.js";

/** Write a generated case as plain-text documents into a fresh folder that holds no truth files. */
export function writeTextCase(c: GeneratedCase): string {
  const dir = mkdtempSync(join(tmpdir(), "cgc-case-"));
  mkdirSync(join(dir, "docs"));
  const documents = c.truth.documents.map((d) => {
    writeFileSync(join(dir, "docs", `${d.docId}.txt`), c.texts[d.docId]!);
    return { docId: d.docId, files: [`docs/${d.docId}.txt`] };
  });
  writeFileSync(join(dir, "case.json"), JSON.stringify({ caseId: c.truth.caseId, documents }));
  return dir;
}
