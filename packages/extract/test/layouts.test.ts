import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateAll, generateLayoutSet } from "@cgc/generator/src/generate.js";
import { runCase } from "../src/pipeline.js";
import { dateReader, loadProfiles } from "../src/profiles.js";
import { findDates, findMoney } from "../src/values.js";
import { writeTextCase } from "./helpers.js";

const FIX = join(import.meta.dirname, "fixtures");
// Test seed only; the evaluation seed is not known when this is written.
const practice = generateLayoutSet(29);
const familyA = practice.cases.filter((c) => c.truth.caseId.startsWith("NL-A"));

describe("generic date and amount readers", () => {
  it("reads common printed date forms by value", () => {
    const iso = (s: string) => findDates(s).map((d) => d.iso);
    expect(iso("DOS: 4/2/25 and 04/02/2025")).toEqual(["2025-04-02", "2025-04-02"]);
    expect(iso("02.04.2025")).toEqual(["2025-04-02"]);
    expect(iso("02-Apr-2025, 2 April 2025, Apr 2, 2025, April 2, 2025, 2025-04-02")).toEqual(Array(5).fill("2025-04-02"));
    expect(iso("MRN 1097347  Tel 555-0154")).toEqual([]);
  });
  it("reads whole amounts only, and never parts of dates", () => {
    const c = (s: string) => findMoney(s).map((m) => m.cents);
    expect(c("$1,450.00 | 1,450.00 | USD 1450.00 | 1450.00 USD")).toEqual([145000, 145000, 145000, 145000]);
    expect(c("11,450.00")).toEqual([1145000]);
    expect(c("seen 02.04.2025")).toEqual([]);
  });
  it("compiles a profile date format", () => {
    expect(dateReader("DD-Mon-YYYY")("Seen 02-Apr-2025")?.iso).toBe("2025-04-02");
    expect(dateReader("M/D/YY")("1/23/25")?.iso).toBe("2025-01-23");
    expect(dateReader("Month D, YYYY")("January 5, 2025")?.iso).toBe("2025-01-05");
    expect(dateReader("DD.MM.YYYY")("31.02.2025")).toBeDefined(); // shape only; impossible days are caught by the citation check
  });
});

describe("source profiles (option1)", () => {
  it("a missing profiles folder means no profiles", async () => {
    await expect(loadProfiles(join(FIX, "no-such-folder"))).resolves.toEqual([]);
  });

  it("rejects an invalid profile loudly instead of skipping it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cgc-prof-"));
    writeFileSync(join(dir, "bad.yaml"), "source: x\ntitles: {}\ndate_format: M/D/YY\nlabels: {}\npatterns:\n  diagnosis: '(unclosed'\n");
    await expect(loadProfiles(dir)).rejects.toThrow(/not a valid regular expression/);
    writeFileSync(join(dir, "bad.yaml"), "source: x\ntitles: {}\nlabels: {}\nunknown_key: 1\n");
    await expect(loadProfiles(dir)).rejects.toThrow(/invalid/);
  });

  it("a profile for one layout recovers that layout's facts exactly on clean text", async () => {
    for (const c of familyA) {
      const dir = writeTextCase(c);
      const before = await runCase(dir, { config: "rules" });
      const r = await runCase(dir, { config: "option1", profilesDir: join(FIX, "profiles") });
      expect(before.chronology.length).toBeLessThan(c.truth.encounters.length);
      expect(r.chronology.map((e) => `${e.docId}|${e.date}`).sort()).toEqual(c.truth.encounters.map((e) => `${e.docId}|${e.date}`).sort());
      expect(r.chronology.flatMap((e) => e.diagnoses.map((d) => `${e.docId}|${e.date}|${d.code}`)).sort()).toEqual(c.truth.encounters.flatMap((e) => e.diagnoses.map((d) => `${e.docId}|${e.date}|${d.code}`)).sort());
      expect(r.bills.flatMap((b) => b.lines.map((l) => `${b.docId}|${l.date}|${l.code}|${l.amountCents}`)).sort()).toEqual(c.truth.bills.flatMap((b) => b.lines.map((l) => `${b.docId}|${l.date}|${l.code}|${l.amountCents}`)).sort());
      expect(r.flags.specialsTotalCents).toBe(c.truth.specialsTotalCents);
      expect(r.emitted.every((e) => e.grounded)).toBe(true);
      expect(r.llmCalls).toBe(0);
    }
  });

  it("when titles collide, the profile that reads the most wins, whatever the file order", async () => {
    const r = await runCase(writeTextCase(familyA[1]!), { config: "option1", profilesDir: join(FIX, "decoy") });
    expect(Object.values(r.readBy!).filter((v) => v.includes("a-decoy"))).toEqual([]);
    expect(r.chronology.length).toBe(familyA[1]!.truth.encounters.length);
  });

  it("never claims a dev or held-out document, so their results cannot change", async () => {
    const dev = generateAll().cases.slice(0, 6);
    for (const c of dev) {
      const r = await runCase(writeTextCase(c), { config: "option1", profilesDir: join(FIX, "profiles") });
      expect(Object.values(r.readBy!).every((v) => v === "rules")).toBe(true);
      const base = await runCase(writeTextCase(c), { config: "rules" });
      expect({ ...r, config: "rules", readBy: undefined }).toEqual({ ...base, readBy: undefined });
    }
  });
});

describe("model fallback (option2)", () => {
  it("keeps values their cited lines support and drops the rest", async () => {
    const c = familyA[0]!;
    const er = c.truth.encounters.find((e) => c.truth.documents.find((d) => d.docId === e.docId)!.type === "er_visit")!;
    const tag = (x: { page: number; line: number }) => `p${x.page}:${x.line}`;
    const printed = (x: { page: number; line: number }) => c.texts[er.docId]!.split("\n")[(x.page - 1) * 40 + x.line - 1]!;
    const dateText = findDates(printed(er.dateCite))[0]!.raw; // the model copies the date as printed
    const answer = {
      doc_type: "er_visit",
      visits: [
        {
          date: dateText,
          date_line: tag(er.dateCite),
          provider: er.provider,
          provider_line: tag(er.providerCite),
          diagnoses: [
            { code: `ICD10 ${er.diagnoses[0]!.code}`, line: tag(er.diagnoses[0]!.cite) }, // copied with its printed prefix
            { code: "S99.999A", line: tag(er.diagnoses[0]!.cite) }, // not on that line
          ],
          procedures: [{ code: `CPT ${er.procedures[0]!.cpt}`, units: 1, line: tag(er.procedures[0]!.cite) }],
        },
        { date: "2031-01-01", date_line: tag(er.dateCite), provider: er.provider, provider_line: tag(er.providerCite), diagnoses: [], procedures: [] }, // date not on its line
        { date: er.date, date_line: "p9:99", provider: er.provider, provider_line: tag(er.providerCite), diagnoses: [], procedures: [] }, // no such line
      ],
    };
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const { prompt, options } = JSON.parse(body) as { prompt: string; options: Record<string, number> };
        const isErDoc = prompt.includes("[p1:3] EMERGENCY CARE NOTE");
        expect(options.num_ctx).toBe(8192);
        res.end(JSON.stringify({ response: JSON.stringify(isErDoc ? answer : { doc_type: "other" }) }));
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const port = (server.address() as AddressInfo).port;
    try {
      const r = await runCase(writeTextCase(c), { config: "option2", llm: { model: "fake", host: `http://127.0.0.1:${port}` } });
      const entries = r.chronology.filter((e) => e.docId === er.docId);
      expect(entries.map((e) => e.date)).toEqual([er.date]);
      expect(entries[0]!.diagnoses.map((d) => [d.code, d.via])).toEqual([[er.diagnoses[0]!.code, "llm"]]);
      expect(entries[0]!.procedures.map((p) => p.code)).toEqual([er.procedures[0]!.cpt]);
      expect(r.dropped.some((d) => d.value === "S99.999A")).toBe(true);
      expect(r.dropped.some((d) => d.value === "2031-01-01")).toBe(true);
      expect(r.readBy![er.docId]).toBe("fallback");
      expect(r.emitted.filter((e) => e.grounded).every((e) => e.cite.docId === er.docId)).toBe(true);
    } finally {
      server.close();
    }
  });
});
