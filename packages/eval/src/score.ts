/**
 * Scoring exactly as defined in docs/eval-plan.md. Reads truth; the pipeline never does.
 */
import { PAGE_LINES, type CaseResult, type CaseTruth, type DocFormat, type EmittedCitation } from "@cgc/schema";

export type Metric = "encounter" | "diagnosis" | "procedure" | "bill_line" | "gap" | "pre_existing" | "contradiction";
export const ITEM_METRICS = ["encounter", "diagnosis", "procedure", "bill_line"] as const;
export interface Counts {
  tp: number;
  fp: number;
  fn: number;
}
export interface CaseScore {
  caseId: string;
  counts: Record<Metric, Counts>;
  byFormat: Record<DocFormat, Record<(typeof ITEM_METRICS)[number], Counts>>;
  provider: { correct: number; total: number };
  citations: { valid: number; total: number };
  citationsByFormat: Record<DocFormat, { valid: number; total: number }>;
  entries: { kept: number; dropped: number };
  specialsErrorCents: number;
  /** Code-to-visit assignment (docs/eval-plan-layouts.md): extracted codes that are true codes in that document, and how many sit on the visit with the right date. */
  assignment: { correct: number; total: number };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/**
 * Every printed date form in any sample layout: 03/14/2025, March 14, 2025, 14-Mar-2025, 2025-03-14,
 * and the procedural layouts' 3/14/25, Mar 14, 2025, 14 March 2025, 14.03.2025. A test shows the
 * procedural forms never occur in dev or held-out documents, so adding them changes no earlier score.
 */
const dateForms = (iso: string) => {
  const [y, m, d] = iso.split("-");
  const mi = Number(m) - 1, di = Number(d);
  return [
    `${m}/${d}/${y}`, `${MONTHS[mi]} ${di}, ${y}`, `${d}-${MON[mi]}-${y}`, iso,
    `${Number(m)}/${di}/${y!.slice(2)}`, `${MON[mi]} ${di}, ${y}`, `${di} ${MONTHS[mi]} ${y}`, `${d}.${m}.${y}`,
  ];
};
const money = (c: number) => `$${(c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
/** Every printed money form in any sample layout: $1,450.00, 1,450.00, USD 1450.00, 1450.00 USD, $1450.00. */
const hasMoney = (line: string, c: number) => {
  const esc = (x: string) => x.replace(/[.$]/g, "\\$&");
  const comma = money(c).slice(1), plain = (c / 100).toFixed(2);
  // Whole amounts only: 1,450.00 must not match inside 11,450.00.
  return (
    new RegExp(`(^|[^\\d,.])\\$?${esc(comma)}(?![\\d])`).test(line) ||
    new RegExp(`USD ${esc(plain)}(?![\\d])`).test(line) ||
    new RegExp(`(^|[^\\d,.])\\$?${esc(plain)} USD`).test(line) ||
    new RegExp(`(^|[^\\d,.])\\$${esc(plain)}(?![\\d])`).test(line)
  );
};
const zero = (): Counts => ({ tp: 0, fp: 0, fn: 0 });

/** Provider names compared without case, punctuation or credentials. */
export function normProvider(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["md", "do", "pt", "dpt", "dr"].includes(w))
    .join(" ");
}

/** Multiset match of keys: returns tp/fp/fn and lets the caller attribute misses. */
function match(truth: string[], pred: string[]): { tp: string[]; fp: string[]; fn: string[] } {
  const left = new Map<string, number>();
  for (const k of truth) left.set(k, (left.get(k) ?? 0) + 1);
  const tp: string[] = [], fp: string[] = [];
  for (const k of pred) {
    const n = left.get(k) ?? 0;
    if (n > 0) {
      tp.push(k);
      left.set(k, n - 1);
    } else fp.push(k);
  }
  const fn = [...left.entries()].flatMap(([k, n]) => Array<string>(n).fill(k));
  return { tp, fp, fn };
}

/** Strict check against the canonical text: the cited line must exist and contain the value exactly. */
export function citationValid(e: EmittedCitation, canonical: Record<string, string[]>): boolean {
  const c = e.cite;
  if (c.line < 1 || c.line > PAGE_LINES || c.page < 1) return false;
  const line = canonical[c.docId]?.[(c.page - 1) * PAGE_LINES + c.line - 1];
  if (line === undefined || !line.trim()) return false;
  switch (e.field) {
    case "date":
      return dateForms(e.value).some((f) => line.includes(f));
    case "diagnosis":
    case "procedure":
    case "pre_existing":
      return line.split(/\s+/).map((t) => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")).includes(e.value);
    case "bill_line": {
      const [date, , amount] = e.value.split("|");
      return dateForms(date!).some((f) => line.includes(f)) && hasMoney(line, Number(amount));
    }
    case "bill_total":
      return hasMoney(line, Number(e.value));
    case "contradiction":
      return /^\d{4}-\d{2}-\d{2}$/.test(e.value) ? dateForms(e.value).some((f) => line.includes(f)) : line.toLowerCase().includes(e.value.toLowerCase());
    default:
      return line.includes(e.value);
  }
}

export function scoreCase(truth: CaseTruth, result: CaseResult, canonical: Record<string, string[]>): CaseScore {
  const fmt = new Map(truth.documents.map((d) => [d.docId, d.format]));
  const formats: DocFormat[] = ["text", "pdf", "scan"];
  const byFormat = Object.fromEntries(formats.map((f) => [f, Object.fromEntries(ITEM_METRICS.map((m) => [m, zero()]))])) as CaseScore["byFormat"];
  const counts = Object.fromEntries(["encounter", "diagnosis", "procedure", "bill_line", "gap", "pre_existing", "contradiction"].map((m) => [m, zero()])) as CaseScore["counts"];

  /** Score one item metric; keys start with docId so misses can be attributed to a format. */
  const item = (m: (typeof ITEM_METRICS)[number], t: string[], p: string[]) => {
    const r = match(t, p);
    counts[m] = { tp: r.tp.length, fp: r.fp.length, fn: r.fn.length };
    const f = (k: string) => fmt.get(k.split("|")[0]!) ?? "text";
    for (const k of r.tp) byFormat[f(k)][m].tp++;
    for (const k of r.fp) byFormat[f(k)][m].fp++;
    for (const k of r.fn) byFormat[f(k)][m].fn++;
  };

  item("encounter", truth.encounters.map((e) => `${e.docId}|${e.date}`), result.chronology.map((e) => `${e.docId}|${e.date}`));
  item("diagnosis", truth.encounters.flatMap((e) => e.diagnoses.map((d) => `${e.docId}|${e.date}|${d.code}`)), result.chronology.flatMap((e) => e.diagnoses.map((d) => `${e.docId}|${e.date}|${d.code}`)));
  item("procedure", truth.encounters.flatMap((e) => e.procedures.map((p) => `${e.docId}|${e.date}|${p.cpt}`)), result.chronology.flatMap((e) => e.procedures.map((p) => `${e.docId}|${e.date}|${p.code}`)));
  item("bill_line", truth.bills.flatMap((b) => b.lines.map((l) => `${b.docId}|${l.date}|${l.code}|${l.amountCents}`)), result.bills.flatMap((b) => b.lines.map((l) => `${b.docId}|${l.date}|${l.code}|${l.amountCents}`)));

  const set = (m: Metric, t: string[], p: string[]) => {
    const r = match(t, p);
    counts[m] = { tp: r.tp.length, fp: r.fp.length, fn: r.fn.length };
  };
  set("gap", truth.treatmentGaps.map((g) => `${g.from}|${g.to}`), result.flags.gaps.map((g) => `${g.from}|${g.to}`));
  set("pre_existing", truth.preExisting.map((p) => p.code), result.flags.preExisting.map((p) => p.code));
  const pair = (k: string, a: string, b: string) => `${k}|${[a, b].sort().join("+")}`;
  set("contradiction", truth.contradictions.map((c) => pair(c.kind, c.a.cite.docId, c.b.cite.docId)), result.flags.contradictions.map((c) => pair(c.kind, c.a.cite.docId, c.b.cite.docId)));

  const truthEnc = new Map(truth.encounters.map((e) => [`${e.docId}|${e.date}`, e]));
  let correct = 0, total = 0;
  for (const e of result.chronology) {
    const t = truthEnc.get(`${e.docId}|${e.date}`);
    if (!t) continue;
    total++;
    if (normProvider(t.provider) === normProvider(e.provider)) correct++;
  }

  const citationsByFormat = Object.fromEntries(formats.map((f) => [f, { valid: 0, total: 0 }])) as CaseScore["citationsByFormat"];
  let valid = 0;
  for (const e of result.emitted) {
    const ok = citationValid(e, canonical);
    if (ok) valid++;
    const f = fmt.get(e.cite.docId) ?? "text";
    citationsByFormat[f].total++;
    if (ok) citationsByFormat[f].valid++;
  }

  // Code-to-visit assignment: of extracted codes that are a true code of some visit in the same
  // document, the share attached to a visit with a date on which that code is true.
  const codeDates = new Map<string, Set<string>>();
  for (const e of truth.encounters)
    for (const c of [...e.diagnoses.map((d) => d.code), ...e.procedures.map((p) => p.cpt)]) {
      const k = `${e.docId}|${c}`;
      if (!codeDates.has(k)) codeDates.set(k, new Set());
      codeDates.get(k)!.add(e.date);
    }
  const assignment = { correct: 0, total: 0 };
  for (const e of result.chronology)
    for (const c of [...e.diagnoses.map((d) => d.code), ...e.procedures.map((p) => p.code)]) {
      const dates = codeDates.get(`${e.docId}|${c}`);
      if (!dates) continue;
      assignment.total++;
      if (dates.has(e.date)) assignment.correct++;
    }

  return {
    caseId: truth.caseId,
    assignment,
    counts,
    byFormat,
    provider: { correct, total },
    citations: { valid, total: result.emitted.length },
    citationsByFormat,
    entries: { kept: result.chronology.length, dropped: result.dropped.filter((d) => d.field === "entry").length },
    specialsErrorCents: Math.abs(result.flags.specialsTotalCents - truth.specialsTotalCents),
  };
}
