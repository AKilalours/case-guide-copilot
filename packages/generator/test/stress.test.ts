import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_LINES, type Citation } from "@cgc/schema";
import { generateAll, generateStress } from "../src/generate.js";
import { buildStressManifest, caseHash } from "../src/io.js";
import { dateForms, money } from "../src/dates.js";
import { MAX_LINE } from "../src/doc.js";
import { layoutDateForms, layoutMoneyForms } from "../src/layouts.js";

const sd = generateStress();
const lineAt = (texts: Record<string, string>, c: Citation) => texts[c.docId]?.split("\n")[(c.page - 1) * PAGE_LINES + c.line - 1];
const hasDate = (l: string | undefined, iso: string) => [...dateForms(iso), ...layoutDateForms(iso)].some((f) => l?.includes(f));
const hasMoney = (l: string | undefined, c: number) => [money(c), ...layoutMoneyForms(c)].some((f) => l?.includes(f));

describe("stress set", () => {
  it("is deterministic and matches its committed manifest", () => {
    expect(generateStress().cases.map(caseHash)).toEqual(sd.cases.map(caseHash));
    expect(buildStressManifest(sd)).toEqual(JSON.parse(readFileSync(resolve(__dirname, "../../../data/stress-manifest.json"), "utf8")));
  });

  it("has 10 cases, 5 per new layout, mostly scans, ids disjoint from dev and held-out", () => {
    expect(sd.cases).toHaveLength(10);
    expect(sd.cases.filter((c) => c.truth.layout === "q")).toHaveLength(5);
    expect(sd.cases.filter((c) => c.truth.layout === "r")).toHaveLength(5);
    const docs = sd.cases.flatMap((c) => c.truth.documents);
    expect(docs.filter((d) => d.format === "scan").length / docs.length).toBeGreaterThan(0.45);
    const main = new Set(generateAll().cases.map((c) => c.truth.caseId));
    for (const c of sd.cases) expect(main.has(c.truth.caseId)).toBe(false);
  });

  it("really changes the layout: no default labels survive on cited lines", () => {
    for (const { truth, texts } of sd.cases)
      for (const e of truth.encounters) {
        expect(lineAt(texts, e.dateCite)).not.toMatch(/^(Date of service|Visit date|Exam date|Date of evaluation):/);
        expect(lineAt(texts, e.dateCite)).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
      }
  });

  it("every planted fact is still on the line its citation names", () => {
    for (const { truth, texts } of sd.cases) {
      for (const e of truth.encounters) {
        expect(hasDate(lineAt(texts, e.dateCite), e.date), `${truth.caseId} ${e.encounterId}`).toBe(true);
        expect(lineAt(texts, e.providerCite)).toContain(e.provider);
        for (const d of e.diagnoses) expect(lineAt(texts, d.cite)).toContain(d.code);
        for (const p of e.procedures) expect(lineAt(texts, p.cite)).toContain(p.cpt);
      }
      for (const b of truth.bills) {
        for (const l of b.lines) expect(hasMoney(lineAt(texts, l.cite), l.amountCents) && hasDate(lineAt(texts, l.cite), l.date)).toBe(true);
        expect(hasMoney(lineAt(texts, b.totalCite), b.totalCents)).toBe(true);
      }
      for (const p of truth.preExisting) expect(lineAt(texts, p.cite)).toContain(p.code);
      for (const c of truth.contradictions)
        for (const side of [c.a, c.b]) {
          const l = lineAt(texts, side.cite);
          if (c.kind === "incident_date") expect(hasDate(l, side.value)).toBe(true);
          if (c.kind === "mechanism" || c.kind === "laterality") expect(l).toContain(side.value);
        }
    }
  });

  it("keeps every line printable", () => {
    for (const c of sd.cases) for (const t of Object.values(c.texts)) for (const l of t.split("\n")) expect(l.length).toBeLessThanOrEqual(MAX_LINE);
  });

  it("stress-layout date and money forms never occur in the dev and held-out documents", () => {
    // So extending the scorer's accepted forms cannot change any dev or held-out score.
    for (const c of generateAll().cases)
      for (const t of Object.values(c.texts)) {
        expect(t).not.toMatch(/\b\d{2}-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}\b/);
        expect(t).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
        expect(t).not.toMatch(/USD \d/);
      }
  });
});
