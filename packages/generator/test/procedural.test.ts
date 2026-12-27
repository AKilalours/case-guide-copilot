import { describe, expect, it } from "vitest";
import { PAGE_LINES, type Citation } from "@cgc/schema";
import { generateAll, generateLayoutSet } from "../src/generate.js";
import { caseHash } from "../src/io.js";
import { MAX_LINE } from "../src/doc.js";
import { allDateForms, allMoneyForms, familySpecs } from "../src/procedural.js";

// Test seeds only. The evaluation seed is not known when these tests are written.
const TEST_SEEDS = [1, 2, 3, 11, 29, 101, 4242, 90001];
const lineAt = (texts: Record<string, string>, c: Citation) => texts[c.docId]?.split("\n")[(c.page - 1) * PAGE_LINES + c.line - 1];
const hasDate = (l: string | undefined, iso: string) => allDateForms(iso).some((f) => l?.includes(f));
const hasMoney = (l: string | undefined, c: number) => allMoneyForms(c).some((f) => l?.includes(f));

describe("procedural layout set (test seeds)", () => {
  const sets = TEST_SEEDS.map((s) => generateLayoutSet(s));

  it("is deterministic per seed and different across seeds", () => {
    expect(generateLayoutSet(1).cases.map(caseHash)).toEqual(sets[0]!.cases.map(caseHash));
    expect(sets[1]!.cases.map(caseHash)).not.toEqual(sets[0]!.cases.map(caseHash));
    expect(JSON.stringify(familySpecs(2))).not.toBe(JSON.stringify(familySpecs(3)));
  });

  it("has 4 families x 6 cases: 1 onboarding, 5 scored, 10 of 20 scored cases as fax", () => {
    for (const ds of sets) {
      expect(ds.cases).toHaveLength(24);
      expect(ds.splits.families.map((f) => f.family)).toEqual(["A", "B", "C", "D"]);
      expect(ds.splits.families.flatMap((f) => f.fax)).toHaveLength(10);
      for (const f of ds.splits.families) {
        expect(f.fax).not.toContain(f.onboarding);
        const onboard = ds.cases.find((c) => c.truth.caseId === f.onboarding)!;
        expect(onboard.truth.documents.every((d) => d.format !== "scan")).toBe(true);
        for (const id of f.fax) expect(ds.cases.find((c) => c.truth.caseId === id)!.truth.documents.every((d) => d.format === "scan")).toBe(true);
      }
    }
  });

  it("families within a set differ from each other", () => {
    for (const ds of sets) expect(new Set(ds.specs.map((s) => JSON.stringify({ ...s, family: "" }))).size).toBe(4);
  });

  it("every planted fact is on its cited line, and every line fits the page", () => {
    for (const ds of sets)
      for (const { truth, texts } of ds.cases) {
        for (const t of Object.values(texts)) for (const l of t.split("\n")) expect(l.length).toBeLessThanOrEqual(MAX_LINE);
        for (const e of truth.encounters) {
          expect(hasDate(lineAt(texts, e.dateCite), e.date), `${ds.seed} ${truth.caseId} ${e.encounterId}`).toBe(true);
          expect(lineAt(texts, e.providerCite)).toContain(e.provider);
          for (const d of e.diagnoses) expect(lineAt(texts, d.cite)).toContain(d.code);
          for (const p of e.procedures) expect(lineAt(texts, p.cite)).toContain(p.cpt);
        }
        for (const b of truth.bills) {
          for (const l of b.lines) expect(hasMoney(lineAt(texts, l.cite), l.amountCents) && hasDate(lineAt(texts, l.cite), l.date), `${ds.seed} ${truth.caseId} ${b.docId}`).toBe(true);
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

  it("refuses to run without an explicit seed", () => {
    expect(() => generateLayoutSet(Number.NaN)).toThrow();
  });

  it("new date and money forms never occur in dev or held-out documents", () => {
    // So accepting them in citation checks cannot change any dev or held-out score.
    for (const c of generateAll().cases)
      for (const t of Object.values(c.texts)) {
        expect(t).not.toMatch(/\b\d{1,2}\/\d{1,2}\/\d{2}(?!\d)/);
        expect(t).not.toMatch(/\b\d{2}\.\d{2}\.\d{4}\b/);
        expect(t).not.toMatch(/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/);
        expect(t).not.toMatch(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}\b/);
        expect(t).not.toMatch(/\$\d{4,}\.\d{2}/);
        expect(t).not.toMatch(/\d USD\b/);
      }
  });
});
