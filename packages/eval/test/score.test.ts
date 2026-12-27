import { describe, expect, it } from "vitest";
import type { CaseResult, CaseTruth, Citation } from "@cgc/schema";
import { generateAll, generateLayoutSet } from "@cgc/generator/src/generate.js";
import { aggregate } from "../src/report.js";
import { citationValid, normProvider, scoreCase } from "../src/score.js";

const cases = generateAll().cases.filter((c) => c.truth.split === "dev").slice(0, 8);
const canon = (texts: Record<string, string>) => Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, v.replace(/\n$/, "").split("\n")]));
const q = (c: Citation) => ({ ...c, quote: "" });

/** A result that reproduces the truth exactly, to check the scorer gives full marks. */
function perfect(t: CaseTruth): CaseResult {
  return {
    caseId: t.caseId,
    config: "rules",
    chronology: t.encounters.map((e, i) => ({
      entryId: `C${i}`, date: e.date, docId: e.docId, docType: "er_visit", facility: e.facility, provider: e.provider,
      dateCite: q(e.dateCite), providerCite: q(e.providerCite),
      diagnoses: e.diagnoses.map((d) => ({ code: d.code, description: d.description, cite: q(d.cite), via: "rules" as const })),
      procedures: e.procedures.map((p) => ({ code: p.cpt, units: p.units, description: p.description, cite: q(p.cite), via: "rules" as const })),
      costCents: null, costCites: [],
    })),
    bills: t.bills.map((b) => ({ docId: b.docId, facility: b.facility, kind: "itemized_bill" as const, lines: b.lines.map((l) => ({ date: l.date, code: l.code, units: 1, amountCents: l.amountCents, cite: q(l.cite), via: "rules" as const })), totalCents: b.totalCents, totalCite: q(b.totalCite) })),
    flags: {
      gaps: t.treatmentGaps.map((g) => ({ ...g, fromCite: q(t.encounters[0]!.dateCite), toCite: q(t.encounters[0]!.dateCite) })),
      preExisting: t.preExisting.map((p) => ({ code: p.code, description: p.description, cite: q(p.cite), via: "rules" as const })),
      contradictions: t.contradictions.map((c) => ({ kind: c.kind, a: { value: c.a.value, cite: q(c.a.cite) }, b: { value: c.b.value, cite: q(c.b.cite) } })),
      specialsTotalCents: t.specialsTotalCents,
      specialsNote: null,
    },
    emitted: [
      ...t.encounters.flatMap((e) => [
        { field: "date" as const, value: e.date, cite: q(e.dateCite), grounded: true },
        { field: "provider" as const, value: e.provider, cite: q(e.providerCite), grounded: true },
        ...e.diagnoses.map((d) => ({ field: "diagnosis" as const, value: d.code, cite: q(d.cite), grounded: true })),
      ]),
      ...t.bills.flatMap((b) => b.lines.map((l) => ({ field: "bill_line" as const, value: `${l.date}|${l.code}|${l.amountCents}`, cite: q(l.cite), grounded: true }))),
    ],
    dropped: [],
    llmCalls: 0,
  };
}

describe("scorer", () => {
  it("code-to-visit assignment: full marks when codes sit on their visits, misses when moved to another visit", () => {
    const c = cases.find((x) => x.truth.encounters.some((e, i) => i > 0 && e.docId === x.truth.encounters[i - 1]!.docId && e.date !== x.truth.encounters[i - 1]!.date))!;
    const t = c.truth;
    expect(scoreCase(t, perfect(t), canon(c.texts)).assignment).toEqual({ correct: expect.any(Number), total: expect.any(Number) });
    const s0 = scoreCase(t, perfect(t), canon(c.texts)).assignment;
    expect(s0.correct).toBe(s0.total);
    // Move every code of one multi-visit document onto its first visit's date.
    const r = perfect(t);
    const i = t.encounters.findIndex((e, k) => k > 0 && e.docId === t.encounters[k - 1]!.docId && e.date !== t.encounters[k - 1]!.date);
    const moved = r.chronology[i]!;
    moved.date = t.encounters[i - 1]!.date;
    const s1 = scoreCase(t, r, canon(c.texts)).assignment;
    const onlyOnMovedDay = moved.diagnoses.concat(moved.procedures as never[]).filter((d) => !t.encounters.some((e) => e.docId === moved.docId && e.date === moved.date && [...e.diagnoses.map((x) => x.code), ...e.procedures.map((x) => x.cpt)].includes(d.code))).length;
    expect(s1.total).toBe(s0.total);
    expect(s1.correct).toBe(s0.total - onlyOnMovedDay);
  });

  it("accepts the procedural layouts' printed dates and amounts in citation checks", () => {
    const ds = generateLayoutSet(29);
    let checked = 0;
    for (const c of ds.cases.slice(0, 6)) {
      const lines = canon(c.texts);
      for (const e of c.truth.encounters) {
        expect(citationValid({ field: "date", value: e.date, cite: q(e.dateCite), grounded: true }, lines)).toBe(true);
        checked++;
      }
      for (const b of c.truth.bills) for (const l of b.lines) {
        expect(citationValid({ field: "bill_line", value: `${l.date}|${l.code}|${l.amountCents}`, cite: q(l.cite), grounded: true }, lines)).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("gives full marks to a perfect result", () => {
    const scores = cases.map((c) => scoreCase(c.truth, perfect(c.truth), canon(c.texts)));
    const r = aggregate(scores);
    for (const k of ["encounter", "diagnosis", "procedure", "bill_line"]) {
      expect(r.metrics[`${k}.precision`]!.value).toBe(1);
      expect(r.metrics[`${k}.recall`]!.value).toBe(1);
    }
    expect(r.metrics["citation.validity"]!.value).toBe(1);
    expect(r.metrics["provider.accuracy"]!.value).toBe(1);
    expect(r.specials.exact).toBe(cases.length);
    expect(Object.values(r.targets).every((t) => t.met)).toBe(true);
  });

  it("counts a missing diagnosis as a miss and a wrong one as a false positive", () => {
    const c = cases[0]!;
    const res = perfect(c.truth);
    const dx = res.chronology[0]!.diagnoses[0]!;
    dx.code = "Z99.89";
    const s = scoreCase(c.truth, res, canon(c.texts));
    expect(s.counts.diagnosis.fp).toBe(1);
    expect(s.counts.diagnosis.fn).toBe(1);
  });

  it("checks citations strictly against the canonical line", () => {
    const c = cases[0]!;
    const e = c.truth.encounters[0]!;
    const lines = canon(c.texts);
    expect(citationValid({ field: "date", value: e.date, cite: q(e.dateCite), grounded: true }, lines)).toBe(true);
    expect(citationValid({ field: "date", value: e.date, cite: q({ ...e.dateCite, line: e.dateCite.line + 1 }), grounded: true }, lines)).toBe(false);
    expect(citationValid({ field: "date", value: e.date, cite: q({ ...e.dateCite, line: 41 }), grounded: true }, lines)).toBe(false);
    const d = e.diagnoses[0]!;
    expect(citationValid({ field: "diagnosis", value: d.code.slice(0, -1), cite: q(d.cite), grounded: true }, lines)).toBe(false);
  });

  it("accepts every sample layout's money form, but only whole amounts", () => {
    const e = (line: string, amount: number) =>
      citationValid({ field: "bill_total", value: String(amount), cite: { docId: "X", page: 1, line: 1, quote: "" }, grounded: true }, { X: [line] });
    expect(e("TOTAL CHARGES      $1,450.00", 145000)).toBe(true);
    expect(e("Balance due: 1,450.00", 145000)).toBe(true);
    expect(e("TOTAL USD 1450.00", 145000)).toBe(true);
    expect(e("TOTAL CHARGES     $11,450.00", 145000)).toBe(false);
    expect(e("TOTAL USD 11450.00", 145000)).toBe(false);
  });

  it("matches providers without credentials or punctuation", () => {
    expect(normProvider("Conrad Haverford, PT, DPT")).toBe(normProvider("conrad haverford"));
    expect(normProvider("Imani Oyelaran, MD")).not.toBe(normProvider("Imani Okafor, MD"));
  });

  it("specials error is the absolute difference in cents", () => {
    const c = cases[1]!;
    const res = perfect(c.truth);
    res.flags.specialsTotalCents += 1234;
    expect(scoreCase(c.truth, res, canon(c.texts)).specialsErrorCents).toBe(1234);
  });
});
