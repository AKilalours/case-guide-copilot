/**
 * Source profiles (Option 1): configuration that teaches the pipeline one document source's layout.
 * A profile is YAML under profiles/ and never code. It names the source's document titles, field labels,
 * section names, date format and line patterns. See profiles/README.md for the format.
 */
import { readdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { SourceCite } from "@cgc/schema";
import type { IngestedDoc, Line } from "./ingest.js";
import { validIcd, type DocFacts, type Visit } from "./rules.js";
import { findDates, lastAmount } from "./values.js";

const list = z.array(z.string().min(1)).default([]);
export const SourceProfile = z
  .object({
    source: z.string().min(1),
    titles: z
      .object({ er_visit: list, imaging_report: list, specialist_note: list, pt_note: list, pharmacy_record: list, itemized_bill: list })
      .partial()
      .strict(),
    /** One or more formats built from YYYY, YY, MM, M, DD, D, Month, Mon and literal characters. */
    date_format: z.union([z.string(), z.array(z.string())]),
    labels: z
      .object({ visit_date: list, provider: list, injury_date: list, mechanism: list, side: list, total: list })
      .partial()
      .strict(),
    sections: z.object({ diagnoses: list, procedures: list, history: list, other: list }).partial().strict().default({}),
    /** Regular expressions with named groups, matched against the line with runs of spaces collapsed. */
    patterns: z
      .object({
        diagnosis: z.string(),
        procedure: z.string(),
        bill_line: z.string(),
        pharmacy_line: z.string(),
        history: z.string(),
        denial: z.string(),
      })
      .partial()
      .strict()
      .default({}),
  })
  .strict();
export type SourceProfile = z.infer<typeof SourceProfile>;
type DocKind = keyof SourceProfile["titles"];

export interface LoadedProfile {
  file: string;
  profile: SourceProfile;
}

/** Every *.yaml profile in a folder. A broken profile fails loudly rather than being skipped. */
export async function loadProfiles(dir: string | undefined): Promise<LoadedProfile[]> {
  if (!dir || !existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => /\.ya?ml$/.test(f)).sort();
  const out: LoadedProfile[] = [];
  for (const f of files) {
    const parsed = SourceProfile.safeParse(parse(await readFile(join(dir, f), "utf8")));
    if (!parsed.success) throw new Error(`profile ${f} is invalid: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
    compilePatterns(parsed.data, f);
    out.push({ file: f, profile: parsed.data });
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const key = (s: string) => norm(s).toUpperCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compilePatterns(p: SourceProfile, file = p.source) {
  const out: Partial<Record<keyof SourceProfile["patterns"], RegExp>> = {};
  for (const [k, v] of Object.entries(p.patterns)) {
    try {
      out[k as keyof SourceProfile["patterns"]] = new RegExp(v, "i");
    } catch (e) {
      throw new Error(`profile ${file}: pattern ${k} is not a valid regular expression (${(e as Error).message})`);
    }
  }
  return out;
}

/** The document type a profile assigns, if one of the first six lines is one of its titles. */
export function claims(p: SourceProfile, doc: IngestedDoc): DocKind | undefined {
  const head = new Set(doc.lines.slice(0, 6).map((l) => key(l.text)));
  for (const [kind, titles] of Object.entries(p.titles) as [DocKind, string[]][]) if (titles.some((t) => head.has(key(t)))) return kind;
  return undefined;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Compile a date format such as "DD-Mon-YYYY" into a reader. */
export function dateReader(format: string): (s: string) => { iso: string; raw: string } | undefined {
  const parts: string[] = [];
  const re = format.replace(/YYYY|YY|MM|Month|Mon|M|DD|D|[^YMD]+/g, (t) => {
    parts.push(t);
    switch (t) {
      case "YYYY": return "(\\d{4})";
      case "YY": return "(\\d{2})";
      case "MM": case "DD": return "(\\d{2})";
      case "M": case "D": return "(\\d{1,2})";
      case "Month": return `(${MONTHS.join("|")})`;
      case "Mon": return `(${MONTHS.map((m) => m.slice(0, 3)).join("|")})`;
      default: parts.pop(); return esc(t);
    }
  });
  const rx = new RegExp(`(?<![\\dA-Za-z])${re}(?![\\d])`, "i");
  return (s) => {
    const m = rx.exec(s);
    if (!m) return undefined;
    let y = 0, mo = 0, d = 0;
    parts.forEach((t, i) => {
      const v = m[i + 1]!;
      if (t === "YYYY") y = Number(v);
      else if (t === "YY") y = 2000 + Number(v);
      else if (t === "MM" || t === "M") mo = Number(v);
      else if (t === "DD" || t === "D") d = Number(v);
      else if (t === "Month" || t === "Mon") mo = MONTHS.findIndex((x) => x.startsWith(v.toLowerCase().slice(0, 3))) + 1;
    });
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return undefined;
    return { iso: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, raw: m[0] };
  };
}

/** Read a document with a profile. Same output shape as the built-in rules. */
export function extractWithProfile(doc: IngestedDoc, p: SourceProfile, kind: DocKind): DocFacts {
  const cite = (l: Line): SourceCite => ({ docId: doc.docId, page: l.page, line: l.line, quote: norm(l.text) });
  const readers = (Array.isArray(p.date_format) ? p.date_format : [p.date_format]).map(dateReader);
  const readDate = (s: string) => {
    for (const r of readers) {
      const d = r(s);
      if (d) return d;
    }
    const g = findDates(s)[0];
    return g ? { iso: g.iso, raw: g.raw } : undefined;
  };
  const rx = compilePatterns(p);
  const titles = new Set(Object.values(p.titles).flat().map(key));
  const sectionOf = (t: string) => {
    const k = key(t).replace(/[:\s]+$/, "");
    for (const [name, heads] of Object.entries(p.sections)) if (heads.some((h) => key(h) === k)) return name;
    return undefined;
  };
  /**
   * Label followed by its value. The label starts the line or a column (after two or more spaces).
   * PDF text layers often join columns with one space, so a label written exactly as printed (same case)
   * is also accepted after a single space: "Referring provider" never matches the label "Provider".
   */
  const labelled = (raw: string, labels: string[] | undefined): string | undefined => {
    const line = raw.trim();
    for (const label of labels ?? []) {
      const m = new RegExp(`(?:^|\\s{2,})${esc(label)}\\s*(?:[:;]\\s*|-\\s+|\\s+)(.+)$`, "i").exec(line);
      if (m) return m[1]!;
    }
    for (const label of labels ?? []) {
      const m = new RegExp(`(?<=\\s)${esc(label)}\\s*(?:[:;]\\s*|-\\s+|\\s+)(.+)$`).exec(line);
      if (m) return m[1]!;
    }
    return undefined;
  };
  const untilGap = (v: string) => v.split(/\s{2,}/)[0]!.trim();

  const facts: DocFacts = {
    docId: doc.docId,
    type: kind,
    facility: norm((doc.lines[0]?.text ?? "").replace(/[^A-Za-z &'-]/g, " ")),
    visits: [],
    injuryDates: [],
    mechanisms: [],
    sides: [],
    history: [],
    denials: [],
    unparsed: [],
  };
  const isBill = kind === "itemized_bill" || kind === "pharmacy_record";
  if (isBill) facts.bill = { kind: kind === "pharmacy_record" ? "pharmacy_record" : "itemized_bill", lines: [] };

  let section = "";
  let cur: Visit | undefined;
  let pendingDate: { iso: string; cite: SourceCite } | undefined;
  let pendingProvider: { name: string; cite: SourceCite } | undefined;

  for (const l of doc.lines) {
    const raw = l.text;
    const text = norm(raw);
    if (!text || titles.has(key(text))) continue;
    const sec = sectionOf(text);
    if (sec) {
      section = sec;
      continue;
    }

    const inj = labelled(raw, p.labels.injury_date);
    if (inj) {
      const d = readDate(inj);
      if (d) facts.injuryDates.push({ value: d.iso, cite: cite(l) });
    }
    const mech = labelled(raw, p.labels.mechanism);
    if (mech) facts.mechanisms.push({ value: untilGap(mech).replace(/\.$/, "").toLowerCase(), cite: cite(l) });
    const side = labelled(raw, p.labels.side);
    const sm = side && /^(right|left)\s+(knee|shoulder|wrist|ankle)\b/i.exec(side.trim());
    if (sm) facts.sides.push({ part: sm[2]!.toLowerCase(), side: sm[1]!.toLowerCase() as "right" | "left", cite: cite(l) });
    const den = rx.denial?.exec(text);
    if (den?.groups?.region) facts.denials.push({ region: den.groups.region.trim().toLowerCase(), cite: cite(l) });
    if (section === "history" && rx.history) {
      const h = rx.history.exec(text);
      const code = h?.groups?.code?.toUpperCase();
      if (h && code && validIcd(code)) {
        const year = h.groups?.year ? Number(h.groups.year) : undefined;
        facts.history.push({ code, description: (h.groups?.description ?? "").replace(/[,.]$/, "").trim(), year, cite: cite(l) });
        continue;
      }
      // Not a history line: read it normally, so a section header missing from the profile cannot hide codes.
    }

    if (!isBill) {
      const dv = labelled(raw, p.labels.visit_date);
      if (dv) {
        const d = readDate(dv);
        if (d) pendingDate = { iso: d.iso, cite: cite(l) };
      }
      // A provider label may share the line with the date label.
      const pv = labelled(raw, p.labels.provider);
      if (pv) {
        const name = untilGap(pv).replace(/[^A-Za-z ,.'-]/g, "").replace(/\s+/g, " ").replace(/[ ,.]+$/, "").trim();
        if (name) pendingProvider = { name, cite: cite(l) };
      }
      if (pendingDate && pendingProvider) {
        cur = { date: pendingDate.iso, dateCite: pendingDate.cite, provider: pendingProvider.name, providerCite: pendingProvider.cite, diagnoses: [], procedures: [] };
        facts.visits.push(cur);
        pendingDate = pendingProvider = undefined;
        continue;
      }
      if (!cur) continue;
      const dx = rx.diagnosis?.exec(text);
      const dcode = dx?.groups?.code?.toUpperCase();
      if (dx && dcode && validIcd(dcode)) {
        cur.diagnoses.push({ code: dcode, description: (dx.groups?.description ?? "").trim(), cite: cite(l) });
        continue;
      }
      const pr = rx.procedure?.exec(text);
      const pcode = pr?.groups?.code;
      if (pr && pcode && /^\d{5}$/.test(pcode)) cur.procedures.push({ code: pcode, units: pr.groups?.units ? Number(pr.groups.units) : 1, description: (pr.groups?.description ?? "").trim(), cite: cite(l) });
      continue;
    }

    const bill = facts.bill!;
    const tot = labelled(raw, p.labels.total);
    if (tot) {
      const c = lastAmount(tot);
      if (c !== undefined) bill.total = { cents: c, cite: cite(l) };
      continue;
    }
    const pat = bill.kind === "itemized_bill" ? rx.bill_line : rx.pharmacy_line;
    const m = pat?.exec(text);
    if (!m?.groups) continue;
    const d = m.groups.date ? readDate(m.groups.date) : undefined;
    const amount = m.groups.amount ? lastAmount(m.groups.amount) : undefined;
    if (!d || amount === undefined) continue;
    if (bill.kind === "itemized_bill") {
      const code = m.groups.code;
      if (!code || !/^\d{5}$/.test(code)) continue;
      bill.lines.push({ date: d.iso, code, units: m.groups.units ? Number(m.groups.units) : 1, amountCents: amount, cite: cite(l) });
    } else bill.lines.push({ date: d.iso, code: "RX", units: 1, amountCents: amount, cite: cite(l) });
  }
  return facts;
}
