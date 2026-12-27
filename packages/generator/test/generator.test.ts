import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GAP_DAYS, PAGE_LINES, type Citation } from "@cgc/schema";
import { generateAll } from "../src/generate.js";
import { buildManifest, caseHash } from "../src/io.js";
import { dateForms, daysBetween, money } from "../src/dates.js";
import { MAX_LINE } from "../src/doc.js";
import { renderPdf, renderScanPages } from "../src/render.js";

const ds = generateAll();
const all = ds.cases;

/** The exact text of a cited line, or undefined if the citation does not resolve. */
function lineAt(texts: Record<string, string>, c: Citation): string | undefined {
  const t = texts[c.docId];
  if (!t) return undefined;
  if (c.line > PAGE_LINES) return undefined;
  return t.split("\n")[(c.page - 1) * PAGE_LINES + (c.line - 1)];
}
const anyForm = (line: string | undefined, iso: string) => dateForms(iso).some((f) => line?.includes(f));

describe("dataset shape", () => {
  it("is deterministic: the same seed gives byte-identical cases", () => {
    const again = generateAll();
    expect(again.cases.map(caseHash)).toEqual(all.map(caseHash));
    expect(again.splits).toEqual(ds.splits);
  });

  it("a different seed gives different cases", () => {
    expect(generateAll(7).cases.map(caseHash)).not.toEqual(all.map(caseHash));
  });

  it("matches the committed manifest, so the held-out set has not drifted", () => {
    const committed = JSON.parse(readFileSync(resolve(__dirname, "../../../data/manifest.json"), "utf8"));
    expect(buildManifest(ds)).toEqual(committed);
  });

  it("has 60 cases split 40 dev / 20 held-out with no overlap", () => {
    expect(all).toHaveLength(60);
    expect(ds.splits.dev).toHaveLength(40);
    expect(ds.splits.holdout).toHaveLength(20);
    expect(new Set([...ds.splits.dev, ...ds.splits.holdout]).size).toBe(60);
    for (const c of all) expect(ds.splits[c.truth.split as "dev" | "holdout"]).toContain(c.truth.caseId);
  });

  it("covers both scenarios in both splits", () => {
    for (const split of ["dev", "holdout"] as const)
      for (const s of ["motor_vehicle", "slip_and_fall"])
        expect(all.some((c) => c.truth.split === split && c.truth.scenario === s)).toBe(true);
  });

  it("gives every case 5-15 documents with the required record types", () => {
    for (const c of all) {
      const types = new Set(c.truth.documents.map((d) => d.type));
      expect(c.truth.documents.length).toBeGreaterThanOrEqual(5);
      expect(c.truth.documents.length).toBeLessThanOrEqual(15);
      for (const t of ["er_visit", "imaging_report", "pt_note", "pharmacy_record", "itemized_bill"] as const) expect(types).toContain(t);
    }
    expect(all.some((c) => c.truth.documents.some((d) => d.type === "specialist_note"))).toBe(true);
  });

  it("uses all three delivery formats", () => {
    const formats = new Set(all.flatMap((c) => c.truth.documents.map((d) => d.format)));
    expect([...formats].sort()).toEqual(["pdf", "scan", "text"]);
  });

  it("keeps every line short enough to print on one PDF line", () => {
    for (const c of all) for (const t of Object.values(c.texts)) for (const l of t.split("\n")) expect(l.length).toBeLessThanOrEqual(MAX_LINE);
  });

  it("records page counts that match the canonical text", () => {
    for (const c of all)
      for (const d of c.truth.documents) {
        const n = c.texts[d.docId]!.replace(/\n$/, "").split("\n").length;
        expect(d.pages).toBe(Math.ceil(n / PAGE_LINES));
      }
  });

  it("includes multi-page documents, so page numbers are exercised", () => {
    expect(all.flatMap((c) => c.truth.documents).filter((d) => d.pages > 1).length).toBeGreaterThan(20);
  });
});

describe("every planted fact sits on the line its citation names", () => {
  it("encounter dates, providers, diagnosis and procedure codes", () => {
    for (const { truth, texts } of all)
      for (const e of truth.encounters) {
        expect(anyForm(lineAt(texts, e.dateCite), e.date), `${truth.caseId} ${e.encounterId} date`).toBe(true);
        expect(lineAt(texts, e.providerCite)).toContain(e.provider);
        for (const d of e.diagnoses) expect(lineAt(texts, d.cite)).toContain(d.code);
        for (const p of e.procedures) expect(lineAt(texts, p.cite)).toContain(p.cpt);
      }
  });

  it("bill lines and bill totals", () => {
    for (const { truth, texts } of all)
      for (const b of truth.bills) {
        for (const l of b.lines) {
          const line = lineAt(texts, l.cite);
          expect(line).toContain(money(l.amountCents));
          expect(anyForm(line, l.date)).toBe(true);
        }
        expect(lineAt(texts, b.totalCite)).toContain(money(b.totalCents));
      }
  });

  it("pre-existing conditions and both sides of each contradiction", () => {
    for (const { truth, texts } of all) {
      for (const p of truth.preExisting) {
        expect(lineAt(texts, p.cite)).toContain(p.code);
        expect(lineAt(texts, p.cite)).toContain(String(p.diagnosedYear));
      }
      for (const c of truth.contradictions) {
        expect(c.a.cite.docId).not.toBe(c.b.cite.docId);
        for (const side of [c.a, c.b]) {
          const line = lineAt(texts, side.cite);
          expect(line, `${truth.caseId} ${c.kind}`).toBeDefined();
          if (c.kind === "incident_date") expect(anyForm(line, side.value)).toBe(true);
          if (c.kind === "mechanism" || c.kind === "laterality") expect(line).toContain(side.value);
        }
        if (c.kind !== "prior_history") expect(c.a.value).not.toBe(c.b.value);
      }
    }
  });
});

describe("planted properties", () => {
  it("bill totals add up and specials equal the sum of all bills", () => {
    for (const { truth } of all) {
      for (const b of truth.bills) expect(b.lines.reduce((s, l) => s + l.amountCents, 0)).toBe(b.totalCents);
      expect(truth.bills.reduce((s, b) => s + b.totalCents, 0)).toBe(truth.specialsTotalCents);
    }
  });

  it("every procedure billed in an encounter appears on a bill", () => {
    for (const { truth } of all) {
      const billed = new Set(truth.bills.flatMap((b) => b.lines.map((l) => `${l.date}|${l.code}`)));
      for (const e of truth.encounters) for (const p of e.procedures) expect(billed).toContain(`${e.date}|${p.cpt}`);
    }
  });

  it("treatment gaps are exactly the 30+ day breaks between encounter dates", () => {
    for (const { truth } of all) {
      const dates = [...new Set(truth.encounters.map((e) => e.date))].sort();
      const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i]!, d)).filter((x) => x >= GAP_DAYS);
      expect(truth.treatmentGaps.map((g) => g.days)).toEqual(gaps);
      expect(truth.treatmentGaps.length).toBeLessThanOrEqual(1);
    }
  });

  it("only some cases carry each flag, in both splits", () => {
    for (const split of ["dev", "holdout"] as const) {
      const cs = all.filter((c) => c.truth.split === split).map((c) => c.truth);
      for (const has of [(t: (typeof cs)[0]) => t.treatmentGaps.length > 0, (t: (typeof cs)[0]) => t.preExisting.length > 0, (t: (typeof cs)[0]) => t.contradictions.length > 0]) {
        const n = cs.filter(has).length;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThan(cs.length);
      }
    }
  });

  it("the first encounter is on or after the incident date", () => {
    for (const { truth } of all) expect(truth.encounters[0]!.date >= truth.incidentDate).toBe(true);
  });
});

describe("rendering", () => {
  const sample = all.flatMap((c) => c.truth.documents.map((d) => ({ c, d }))).find(({ d }) => d.pages > 1)!;
  const text = sample.c.texts[sample.d.docId]!;

  it("digital PDF has one page per canonical page", async () => {
    const pdf = (await renderPdf(text)).toString("latin1");
    expect(pdf.match(/\/Type \/Page\b(?!s)/g)?.length).toBe(sample.d.pages);
  });

  it("digital PDF bytes are deterministic", async () => {
    expect((await renderPdf(text)).equals(await renderPdf(text))).toBe(true);
  });

  it("scan renders one image per page", () => {
    expect(renderScanPages(text, 1)).toHaveLength(sample.d.pages);
  });

  let hasTesseract = true;
  try {
    execFileSync("tesseract", ["--version"], { stdio: "ignore" });
  } catch {
    hasTesseract = false;
  }
  it.skipIf(!hasTesseract)("scanned page is still legible to OCR (most words recovered)", () => {
    const dir = mkdtempSync(join(tmpdir(), "cgc-"));
    const img = join(dir, "p1.png");
    writeFileSync(img, renderScanPages(text, 42)[0]!);
    const ocr = execFileSync("tesseract", [img, "-", "--psm", "6"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const words = (s: string) => s.split(/\s+/).filter((w) => w.length >= 4);
    const want = words(text.split("\n").slice(0, PAGE_LINES).join(" "));
    const got = new Set(words(ocr));
    const hit = want.filter((w) => got.has(w)).length / want.length;
    expect(hit).toBeGreaterThan(0.7);
  });
});
