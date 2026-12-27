import type { DocType, SourceCite } from "@cgc/schema";
import type { IngestedDoc, Line } from "./ingest.js";

// ---- value parsing -------------------------------------------------------------------------

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export const DATE_RE = /(\d{2})\/(\d{2})\/(\d{4})|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})/i;
const pad = (n: number | string) => String(n).padStart(2, "0");

/** First date on a line, as ISO, plus the exact text it came from. */
export function parseDate(s: string): { iso: string; raw: string } | undefined {
  const m = DATE_RE.exec(s);
  if (!m) return undefined;
  let iso: string;
  if (m[1]) iso = `${m[3]}-${m[1]}-${m[2]}`;
  else iso = `${m[6]}-${pad(MONTHS.indexOf(m[4]!.toLowerCase()) + 1)}-${pad(m[5]!)}`;
  const [y, mo, d] = iso.split("-").map(Number);
  if (mo! < 1 || mo! > 12 || d! < 1 || d! > 31 || y! < 1990 || y! > 2100) return undefined;
  return { iso, raw: m[0] };
}

/** The last dollar amount on a line (the amount column is rightmost). */
export function lastMoney(s: string): number | undefined {
  const all = [...s.matchAll(/\$\s?([\d,]+)\.(\d{2})/g)];
  const m = all[all.length - 1];
  return m ? Number(m[1]!.replace(/,/g, "")) * 100 + Number(m[2]) : undefined;
}

export function parseMoney(s: string): number | undefined {
  const m = /\$\s?([\d,]+)\.(\d{2})/.exec(s);
  return m ? Number(m[1]!.replace(/,/g, "")) * 100 + Number(m[2]) : undefined;
}

/** ICD-10-CM shape: letter, two digits, optional dot and up to four more characters. */
export const ICD_RE = /\b([A-TV-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?)\b/;
export const CPT_RE = /\b(\d{5})\b/;

/**
 * Shape check for an ICD-10-CM code. Injury and poisoning codes (S, T) need the 7th character
 * (A initial, D subsequent, S sequela), so "S39.012" is incomplete and rejected.
 */
export function validIcd(code: string): boolean {
  if (!/^[A-TV-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?$/.test(code)) return false;
  if (/^[ST]/.test(code)) return /^[ST][0-9]{2}\.[0-9A-Z]{3}[ADS]$/.test(code);
  return true;
}

/**
 * Deterministic OCR repair for a code token in a diagnosis line: a leading S printed as $, § or 5,
 * a hyphen printed for the dot, lowercase letters. Returns a code only if the repaired form is valid.
 */
export function repairIcd(token: string): string | undefined {
  const t = token.toUpperCase().replace(/^[$§5]/, "S").replace(/^([A-Z][0-9]{2})[-,]/, "$1.");
  return validIcd(t) ? t : undefined;
}

/** Fold characters that OCR commonly confuses, so grounding checks tolerate them. */
export function fold(s: string): string {
  return s
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[O]/g, "0")
    .replace(/[IL|]/g, "1")
    .replace(/[S$§]/g, "5")
    .replace(/B/g, "8")
    .replace(/[‘’`´]/g, "'")
    .replace(/(.)\1+/g, "$1"); // OCR doubles letters (XXX for XX); compare with runs collapsed
}

// ---- document facts ----------------------------------------------------------------------

export interface Visit {
  date: string;
  dateCite: SourceCite;
  provider: string;
  providerCite: SourceCite;
  diagnoses: { code: string; description: string; cite: SourceCite }[];
  procedures: { code: string; units: number; description: string; cite: SourceCite }[];
}
export interface BillLineFact {
  date: string;
  code: string;
  units: number;
  amountCents: number;
  cite: SourceCite;
}
export interface Unparsed {
  expect: "diagnosis" | "procedure" | "bill_line";
  /** Index of the visit the line sits in (clinical documents), or -1. */
  visitIdx: number;
  cite: SourceCite;
}
export interface DocFacts {
  docId: string;
  type: DocType | "unknown";
  facility: string;
  visits: Visit[];
  bill?: { kind: "itemized_bill" | "pharmacy_record"; lines: BillLineFact[]; total?: { cents: number; cite: SourceCite } };
  injuryDates: { value: string; cite: SourceCite }[];
  mechanisms: { value: string; cite: SourceCite }[];
  sides: { part: string; side: "right" | "left"; cite: SourceCite }[];
  history: { code: string; description: string; year?: number; cite: SourceCite }[];
  denials: { region: string; cite: SourceCite }[];
  unparsed: Unparsed[];
}

export function classify(lines: Line[]): DocType | "unknown" {
  const head = lines.slice(0, 6).map((l) => l.text.toUpperCase()).join(" ");
  if (/EMERGENCY\s+DEPARTMENT/.test(head)) return "er_visit";
  if (/ITEMIZED\s+STATEMENT/.test(head)) return "itemized_bill";
  if (/MEDICATION\s+HISTORY/.test(head)) return "pharmacy_record";
  if (/RADIOLOGY|IMAGING\s+REPORT|MRI\s+REPORT/.test(head)) return "imaging_report";
  if (/PHYSICAL\s+THERAPY/.test(head)) return "pt_note";
  if (/CONSULTATION|FOLLOW-?UP\s+VISIT/.test(head)) return "specialist_note";
  return "unknown";
}

const DX_SECTIONS = new Set(["DIAGNOSES", "ASSESSMENT", "INDICATION"]);
const PROC_SECTIONS = new Set(["SERVICES", "PROCEDURES", "EXAMS", "EXAM"]);
const HISTORY_SECTIONS = new Set(["PAST MEDICAL HISTORY", "MEDICAL HISTORY"]);
const KNOWN_SECTIONS = [...DX_SECTIONS, ...PROC_SECTIONS, ...HISTORY_SECTIONS, "CHIEF COMPLAINT", "HISTORY OF PRESENT ILLNESS", "HISTORY", "INTERVAL HISTORY", "PHYSICAL EXAM", "DISPOSITION", "FINDINGS", "IMPRESSION", "PLAN", "SUBJECTIVE", "OBJECTIVE"];

function sectionOf(text: string): string | undefined {
  const t = text.replace(/[^A-Za-z -]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  return KNOWN_SECTIONS.find((s) => t === s);
}

const DATE_LABEL = /(Date of service|Visit date|Exam date|Date of evaluation)\s*[:;]/i;
const PROVIDER_LABEL = /(?<!Referring )(?<!Ordering )(Attending physician|Interpreting radiologist|Provider|Therapist)\s*[:;]\s*(.+?)(?:\s{2,}|$)/i;
const cleanName = (s: string) => s.replace(/[^A-Za-z ,.'-]/g, "").replace(/\s+/g, " ").replace(/[ ,.]+$/, "").trim();

export function extractFacts(doc: IngestedDoc): DocFacts {
  const cite = (l: Line): SourceCite => ({ docId: doc.docId, page: l.page, line: l.line, quote: l.text.replace(/\s+/g, " ").trim() });
  const type = classify(doc.lines);
  const facts: DocFacts = {
    docId: doc.docId,
    type,
    facility: (doc.lines[0]?.text ?? "").replace(/[^A-Za-z &'-]/g, " ").replace(/\s+/g, " ").trim(),
    visits: [],
    injuryDates: [],
    mechanisms: [],
    sides: [],
    history: [],
    denials: [],
    unparsed: [],
  };
  const clinical = type !== "itemized_bill" && type !== "pharmacy_record";
  let section = "";
  let cur: Visit | undefined;
  let pendingDate: { iso: string; cite: SourceCite } | undefined;
  let pendingProvider: { name: string; cite: SourceCite } | undefined;
  const openVisit = () => {
    if (!pendingDate || !pendingProvider) return;
    cur = { date: pendingDate.iso, dateCite: pendingDate.cite, provider: pendingProvider.name, providerCite: pendingProvider.cite, diagnoses: [], procedures: [] };
    facts.visits.push(cur);
    pendingDate = pendingProvider = undefined;
  };
  if (!clinical) facts.bill = { kind: type === "pharmacy_record" ? "pharmacy_record" : "itemized_bill", lines: [] };

  for (const l of doc.lines) {
    const text = l.text.replace(/\s+/g, " ").trim();
    const sec = sectionOf(text);
    if (sec) {
      section = sec;
      continue;
    }

    // Case-level statements, any document.
    const inj = /Date of injury\s*[:;]\s*(.+)$/i.exec(text);
    if (inj) {
      const d = parseDate(inj[1]!);
      if (d) facts.injuryDates.push({ value: d.iso, cite: cite(l) });
    }
    const mech = /^Mechanism\s*[:;]\s*(.+?)\.?$/i.exec(text);
    if (mech) facts.mechanisms.push({ value: mech[1]!.toLowerCase(), cite: cite(l) });
    const side = /(?:Injured side|Complaint)\s*[:;]\s*(right|left)\s+(knee|shoulder|wrist|ankle)/i.exec(text);
    if (side) facts.sides.push({ part: side[2]!.toLowerCase(), side: side[1]!.toLowerCase() as "right" | "left", cite: cite(l) });
    const deny = /denies any prior injury to the ([a-z ]+)/i.exec(text);
    if (deny) facts.denials.push({ region: deny[1]!.trim().toLowerCase(), cite: cite(l) });
    if (HISTORY_SECTIONS.has(section)) {
      const m = /^(.+?)\s*\(([A-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?)\)/.exec(text);
      if (m) {
        const year = /diagnosed\s+(\d{4})/i.exec(text)?.[1];
        facts.history.push({ code: m[2]!, description: m[1]!.replace(/[,.]$/, ""), year: year ? Number(year) : undefined, cite: cite(l) });
      }
    }

    if (clinical) {
      if (DATE_LABEL.test(text)) {
        const d = parseDate(text);
        if (d) pendingDate = { iso: d.iso, cite: cite(l) };
      }
      const prov = PROVIDER_LABEL.exec(text);
      if (prov) pendingProvider = { name: cleanName(prov[2]!), cite: cite(l) };
      if (pendingDate && pendingProvider) {
        openVisit();
        continue;
      }
      if (!cur) continue;
      const isDxContext = DX_SECTIONS.has(section) || /^[DdPpBb]x\s*[:;]/.test(text);
      if (isDxContext) {
        // Light cleanup only: uppercase the code token and drop trailing punctuation.
        const m = /^(?:[A-Za-z]x\s*[:;]\s*)?(\S+?)[.,:;]?\s+(.+)$/.exec(text);
        const code = m ? repairIcd(m[1]!) : undefined;
        if (m && code) cur.diagnoses.push({ code, description: m[2]!, cite: cite(l) });
        else facts.unparsed.push({ expect: "diagnosis", visitIdx: facts.visits.length - 1, cite: cite(l) });
        continue;
      }
      if (PROC_SECTIONS.has(section) || /^\d{5}\b/.test(text)) {
        const m = /^(\d{5})[.,:;]?\s+(?:[xX×](\d+)\s+)?(.+)$/.exec(text);
        if (m) cur.procedures.push({ code: m[1]!, units: m[2] ? Number(m[2]) : 1, description: m[3]!, cite: cite(l) });
        else if (PROC_SECTIONS.has(section)) facts.unparsed.push({ expect: "procedure", visitIdx: facts.visits.length - 1, cite: cite(l) });
      }
      continue;
    }

    // Bills and pharmacy records. Light cleanup: trim OCR debris at both ends of the row.
    const bill = facts.bill!;
    const row = text.replace(/^[^0-9A-Za-z$]+/, "").replace(/[^0-9A-Za-z]+$/, "");
    if (/^TOTAL\s+(?:PATIENT\s+)?CHARGES/i.test(row)) {
      const total = lastMoney(row);
      if (total !== undefined) bill.total = { cents: total, cite: cite(l) };
      continue;
    }
    const d = parseDate(row);
    if (!d || !row.startsWith(d.raw)) continue; // table rows start with the date
    const amount = lastMoney(row);
    const rest = row.slice(d.raw.length);
    if (bill.kind === "itemized_bill") {
      const code = /^[.,:;]?\s*(\d{5})\b/.exec(rest)?.[1];
      if (!code || amount === undefined) {
        facts.unparsed.push({ expect: "bill_line", visitIdx: -1, cite: cite(l) });
        continue;
      }
      const units = /\s(\d{1,2})\s+\S?\$[\d,]+\.\d{2}\S*$/.exec(row)?.[1];
      bill.lines.push({ date: d.iso, code, units: units ? Number(units) : 1, amountCents: amount, cite: cite(l) });
    } else if (amount !== undefined) {
      bill.lines.push({ date: d.iso, code: "RX", units: 1, amountCents: amount, cite: cite(l) });
    } else facts.unparsed.push({ expect: "bill_line", visitIdx: -1, cite: cite(l) });
  }
  return facts;
}
