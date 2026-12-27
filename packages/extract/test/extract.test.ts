import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateAll } from "@cgc/generator/src/generate.js";
import { fromText } from "../src/ingest.js";
import { codeOnLine, grounded, runCase } from "../src/pipeline.js";
import { fold, lastMoney, parseDate, repairIcd, validIcd } from "../src/rules.js";
import { writeTextCase } from "./helpers.js";

const dev = generateAll().cases.filter((c) => c.truth.split === "dev").slice(0, 6);

describe("parsing helpers", () => {
  it("reads both printed date forms", () => {
    expect(parseDate("Visit date: March 4, 2025")?.iso).toBe("2025-03-04");
    expect(parseDate("Date of service: 11/30/2024   Arrival")?.iso).toBe("2024-11-30");
    expect(parseDate("13/45/2024")).toBeUndefined();
  });
  it("takes the rightmost amount on a bill row", () => {
    expect(lastMoney('07/17/2025 97110 Therapeutic exercise al "$65.00°')).toBe(6500);
    expect(lastMoney("TOTAL CHARGES $1,844.00")).toBe(184400);
  });
  it("repairs predictable OCR confusions in diagnosis codes, and nothing else", () => {
    expect(repairIcd("$13.4xXD")).toBe("S13.4XXD");
    expect(repairIcd("§39.012D")).toBe("S39.012D");
    expect(repairIcd("S13-4XXA")).toBe("S13.4XXA");
    expect(repairIcd("S13.4XxXD")).toBeUndefined(); // left for the model
    expect(repairIcd("Hypertension")).toBeUndefined();
  });
  it("requires the 7th character on injury codes", () => {
    expect(validIcd("S39.012D")).toBe(true);
    expect(validIcd("S39.012")).toBe(false);
    expect(validIcd("M47.816")).toBe(true);
    expect(validIcd("I10")).toBe(true);
  });
  it("matches a code to a whole token after OCR folding, with no other tolerance", () => {
    expect(codeOnLine("S13.4XXD", "$13.4XXD Sprain of ligaments")).toBe(true);
    expect(codeOnLine("S13.4XXD", "S13.4XxXD Sprain")).toBe(true);
    expect(codeOnLine("S13.4XXA", "S13-4XXA Sprain")).toBe(true);
    expect(codeOnLine("S39.012", "§39.012D Strain")).toBe(false); // missing 7th character
    expect(codeOnLine("S53.502A", "$63.502A Unspecified sprain")).toBe(false); // a changed digit is a different code
    expect(codeOnLine("99213", "99214 Office visit")).toBe(false);
    expect(grounded("procedure", "99213", "SERVICES")).toBe(false);
  });
  it("folds OCR look-alikes", () => {
    expect(fold("$13.4xXD")).toBe(fold("S13.4XXD"));
  });
  it("paginates text at 40 lines and keeps blank-line numbering", () => {
    const doc = fromText("D01", ["a", "", "b", ...Array(40).fill("x")].join("\n"));
    expect(doc.lines[1]).toMatchObject({ page: 1, line: 3, text: "b" });
    expect(doc.lines.at(-1)).toMatchObject({ page: 2, line: 3 });
  });
});

describe("pipeline on text documents", async () => {
  const results = await Promise.all(dev.map(async (c) => ({ c, r: await runCase(writeTextCase(c), { config: "rules" }) })));

  it("never reads truth: runs from a folder that holds only the delivered documents", () => {
    expect(results).toHaveLength(dev.length);
    for (const { r } of results) expect(r.chronology.length).toBeGreaterThan(0);
  });

  it("source code never refers to truth files", () => {
    const dir = resolve(__dirname, "../src");
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f), "utf8")).not.toMatch(/truth/i);
  });

  it("every shown value has a citation whose line contains it", () => {
    for (const { r } of results) {
      for (const e of r.chronology) {
        expect(grounded("date", e.date, e.dateCite.quote)).toBe(true);
        expect(grounded("provider", e.provider, e.providerCite.quote)).toBe(true);
        for (const d of e.diagnoses) expect(codeOnLine(d.code, d.cite.quote)).toBe(true);
        for (const p of e.procedures) expect(codeOnLine(p.code, p.cite.quote)).toBe(true);
      }
      for (const b of r.bills) for (const l of b.lines) expect(grounded("bill_line", `${l.date}|${l.code}|${l.amountCents}`, l.cite.quote)).toBe(true);
    }
  });

  it("recovers the planted chronology, flags and specials exactly on clean text", () => {
    for (const { c, r } of results) {
      expect(r.chronology.map((e) => `${e.docId}|${e.date}`).sort()).toEqual(c.truth.encounters.map((e) => `${e.docId}|${e.date}`).sort());
      expect(r.flags.gaps.map((g) => g.days)).toEqual(c.truth.treatmentGaps.map((g) => g.days));
      expect(r.flags.preExisting.map((p) => p.code)).toEqual(c.truth.preExisting.map((p) => p.code));
      expect(r.flags.contradictions.map((x) => x.kind).sort()).toEqual(c.truth.contradictions.map((x) => x.kind).sort());
      expect(r.flags.specialsTotalCents).toBe(c.truth.specialsTotalCents);
    }
  });

  it("keeps a model repair that the cited line supports and drops one it does not", async () => {
    // Fake local model: answers by line content, so no Ollama is needed in tests.
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const prompt = JSON.parse(body).prompt as string;
        const response = prompt.includes("S13.4XxXA") ? { code: "S13.4XXA" } : prompt.includes("??") ? { code: "S99.999A" } : { related: true };
        res.end(JSON.stringify({ response: JSON.stringify(response) }));
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const port = (server.address() as AddressInfo).port;
    const c = structuredClone(dev.find((x) => x.truth.scenario === "motor_vehicle" && x.truth.encounters[0]!.diagnoses.length >= 2)!);
    const er = c.truth.encounters[0]!;
    const [first, second] = er.diagnoses;
    const lines = c.texts[er.docId]!.split("\n");
    const at = (cite: { page: number; line: number }) => (cite.page - 1) * 40 + cite.line - 1;
    lines[at(first!.cite)] = lines[at(first!.cite)]!.replace(first!.code, "S13.4XxXA"); // OCR doubled a letter: rules leave it, the model repairs it
    lines[at(second!.cite)] = lines[at(second!.cite)]!.replace(second!.code, "??"); // unreadable: any answer is unsupported
    c.texts[er.docId] = lines.join("\n");
    try {
      const rules = await runCase(writeTextCase(c), { config: "rules" });
      const llm = await runCase(writeTextCase(c), { config: "rules+llm", llm: { model: "fake", host: `http://127.0.0.1:${port}` } });
      const codes = (r: typeof rules) => r.chronology.find((e) => e.docId === er.docId && e.date === er.date)!.diagnoses;
      expect(codes(rules).map((d) => d.code)).not.toContain("S13.4XXA");
      expect(first!.code).toBe("S13.4XXA"); // motor vehicle cases list the neck first
      expect(codes(llm).find((d) => d.code === "S13.4XXA")?.via).toBe("llm");
      expect(codes(llm).map((d) => d.code)).not.toContain("S99.999A");
      expect(llm.dropped.some((d) => d.value === "S99.999A")).toBe(true);
      expect(llm.llmCalls).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});
