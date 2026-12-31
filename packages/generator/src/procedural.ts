/**
 * Procedural document layouts for the unseen-layout evaluation (docs/eval-plan-layouts.md).
 *
 * A seed picks, independently per layout family, one option from each list below: titles, field labels,
 * label separator, section names, date format, money format, code placement, procedure style, bill and
 * pharmacy column order, history and denial wording. Lines written in the default layout are rewritten
 * into the family's layout, keeping every value and every line position, so ground-truth citations stay
 * exact.
 */
import { Rng } from "./rng.js";

// ---- value formats ---------------------------------------------------------------------------

export const DATE_FORMATS = ["MM/DD/YYYY", "M/D/YY", "DD-Mon-YYYY", "YYYY-MM-DD", "Mon D, YYYY", "D Month YYYY", "DD.MM.YYYY", "Month D, YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export const MONEY_FORMATS = ["$1,450.00", "1,450.00", "USD 1450.00", "1450.00 USD", "$1450.00"] as const;
export type MoneyFormat = (typeof MONEY_FORMATS)[number];

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatDate(fmt: DateFormat, iso: string): string {
  const [y, m, d] = iso.split("-");
  const mi = Number(m) - 1, di = Number(d);
  switch (fmt) {
    case "MM/DD/YYYY": return `${m}/${d}/${y}`;
    case "M/D/YY": return `${Number(m)}/${di}/${y!.slice(2)}`;
    case "DD-Mon-YYYY": return `${d}-${MON[mi]}-${y}`;
    case "YYYY-MM-DD": return iso;
    case "Mon D, YYYY": return `${MON[mi]} ${di}, ${y}`;
    case "D Month YYYY": return `${di} ${MONTHS[mi]} ${y}`;
    case "DD.MM.YYYY": return `${d}.${m}.${y}`;
    case "Month D, YYYY": return `${MONTHS[mi]} ${di}, ${y}`;
  }
}
export function formatMoney(fmt: MoneyFormat, cents: number): string {
  const plain = (cents / 100).toFixed(2);
  const comma = plain.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  switch (fmt) {
    case "$1,450.00": return `$${comma}`;
    case "1,450.00": return comma;
    case "USD 1450.00": return `USD ${plain}`;
    case "1450.00 USD": return `${plain} USD`;
    case "$1450.00": return `$${plain}`;
  }
}
/** Every printed form of a date or an amount in any procedural layout, for citation checks. */
export const allDateForms = (iso: string) => [...new Set(DATE_FORMATS.map((f) => formatDate(f, iso)))];
export const allMoneyForms = (cents: number) => [...new Set(MONEY_FORMATS.map((f) => formatMoney(f, cents)))];

// ---- option lists ----------------------------------------------------------------------------

const TITLE_OPTIONS: Record<string, string[]> = {
  "EMERGENCY DEPARTMENT PHYSICIAN RECORD": ["ED Visit Record", "EMERGENCY CARE NOTE", "Emergency Services Summary", "ER PHYSICIAN DOCUMENTATION", "Acute Care Visit"],
  "DEPARTMENT OF RADIOLOGY - IMAGING REPORT": ["RADIOLOGY RESULT", "Imaging Study Report", "X-RAY / CT REPORT", "Diagnostic Radiology", "Image Interpretation"],
  "NEW PATIENT CONSULTATION": ["Orthopedic Consult", "NEW PATIENT VISIT", "Specialist Evaluation", "INITIAL CONSULT NOTE", "Consultation Report"],
  "FOLLOW-UP VISIT": ["Orthopedic Follow-up", "RETURN VISIT", "Progress Note", "FOLLOW UP NOTE", "Established Patient Visit"],
  "MRI REPORT": ["MR IMAGING REPORT", "Magnetic Resonance Study", "MRI RESULT", "Advanced Imaging Report", "MR Interpretation"],
  "PHYSICAL THERAPY INITIAL EVALUATION": ["Therapy Evaluation", "PT EVAL NOTE", "Rehab Initial Assessment", "INITIAL THERAPY ASSESSMENT", "Physical Rehab Evaluation"],
  "PHYSICAL THERAPY DAILY NOTES": ["Therapy Visit Log", "PT DAILY TREATMENT", "Rehab Session Notes", "TREATMENT FLOWSHEET", "Therapy Progress Log"],
  "PATIENT MEDICATION HISTORY": ["Dispensing History", "PHARMACY PROFILE", "Medication Fill Log", "RX DISPENSE REPORT", "Pharmacy Claims History"],
  "ITEMIZED STATEMENT OF CHARGES": ["Itemized Bill", "STATEMENT OF ACCOUNT", "Charge Detail", "BILLING SUMMARY", "Patient Account Statement"],
};
const SECTION_OPTIONS: Record<string, string[]> = {
  "CHIEF COMPLAINT": ["Presenting problem", "REASON FOR VISIT", "Complaint", "CC"],
  "HISTORY OF PRESENT ILLNESS": ["Narrative", "HISTORY", "Present illness", "HPI"],
  "PAST MEDICAL HISTORY": ["Medical history", "PRIOR HISTORY", "Past history", "PMH"],
  "MEDICAL HISTORY": ["Medical history", "PRIOR HISTORY", "Past history", "PMH"],
  "PHYSICAL EXAM": ["Exam", "OBJECTIVE FINDINGS", "Physical", "PE"],
  DIAGNOSES: ["Diagnosis codes", "FINAL DIAGNOSES", "Clinical diagnoses", "DX"],
  ASSESSMENT: ["Diagnosis codes", "IMPRESSION", "Assessment and diagnoses", "DX"],
  INDICATION: ["Clinical history", "REASON FOR EXAM", "Indications", "HISTORY GIVEN"],
  SERVICES: ["Billing codes", "CHARGES", "Services provided", "CPT"],
  PROCEDURES: ["Billing codes", "SERVICES PERFORMED", "Procedures done", "CPT"],
  EXAMS: ["Studies", "EXAMINATIONS", "Imaging performed", "STUDY"],
  EXAM: ["Study", "EXAMINATION", "Imaging performed", "STUDY"],
  DISPOSITION: ["Discharge plan", "DISCHARGE", "Disposition", "OUTCOME"],
  FINDINGS: ["Observations", "FINDINGS", "Report", "RESULTS"],
  IMPRESSION: ["Conclusion", "SUMMARY", "Impression", "OPINION"],
  PLAN: ["Plan of care", "RECOMMENDATIONS", "Next steps", "PLAN"],
  HISTORY: ["Narrative", "HISTORY", "Present illness", "HPI"],
  "INTERVAL HISTORY": ["Since last visit", "INTERVAL", "Update", "PROGRESS"],
  SUBJECTIVE: ["Patient report", "SUBJECTIVE", "Reported", "S"],
  OBJECTIVE: ["Measurements", "OBJECTIVE", "Observed", "O"],
};
const LABELS = {
  patient: ["Patient", "Name", "Patient name", "Pt"],
  dob: ["DOB", "Birth date", "Date of birth", "Born"],
  mrn: ["MRN", "Chart #", "Record no.", "Patient ID"],
  serviceDate: ["Date of service", "DOS", "Service date", "Visit date", "Encounter date", "Seen on"],
  arrival: ["Arrival", "Time in", "Arrived", "Check-in"],
  examDate: ["Exam date", "Study date", "Performed", "Date of exam", "Imaging date"],
  injuryDate: ["Date of injury", "DOI", "Injury date", "Date injured", "Accident date"],
  statementDate: ["Statement date", "Billed on", "Statement", "Invoice date"],
  reportDate: ["Report date", "Printed", "Run date", "As of"],
  attending: ["Attending", "Physician", "Treating physician", "ED physician", "Provider"],
  provider: ["Provider", "Physician", "Seen by", "Clinician", "Treating doctor"],
  radiologist: ["Radiologist", "Read by", "Interpreted by", "Reading physician"],
  therapist: ["Therapist", "Treating therapist", "Clinician", "PT"],
  mechanism: ["Mechanism", "MOI", "Mechanism of injury", "How injured", "Injury mechanism"],
  side: ["Injured side", "Side", "Affected side", "Laterality", "Involved"],
  account: ["Account number", "Acct", "Account #", "Guarantor no."],
} as const;
const SEPARATORS = [": ", " - ", ": ", " "] as const;
const DX_STYLES = ["code-first", "desc-bracket", "desc-paren", "icd-colon"] as const;
const PROC_STYLES = ["code-first", "cpt-dash", "desc-slash", "bracket"] as const;
const BILL_ORDERS = [["date", "code", "desc", "units", "amount"], ["code", "desc", "date", "units", "amount"], ["date", "desc", "code", "units", "amount"], ["date", "code", "units", "amount", "desc"]] as const;
const BILL_SEPARATORS = ["  ", " | "] as const;
const TOTAL_LABELS = ["TOTAL CHARGES", "Balance due", "Amount due", "Total", "TOTAL BILLED"];
const HISTORY_STYLES = ["desc-paren-year", "code-first-since", "bracket-dx-year"] as const;
const DENIAL_STYLES = ["denies-prior", "no-history-of", "negative-for"] as const;

export interface LayoutSpec {
  family: string;
  dateFormat: DateFormat;
  moneyFormat: MoneyFormat;
  sep: (typeof SEPARATORS)[number];
  titles: Record<string, string>;
  sections: Record<string, string>;
  labels: { [K in keyof typeof LABELS]: string };
  dxStyle: (typeof DX_STYLES)[number];
  procStyle: (typeof PROC_STYLES)[number];
  billOrder: readonly string[];
  billSep: (typeof BILL_SEPARATORS)[number];
  totalLabel: string;
  historyStyle: (typeof HISTORY_STYLES)[number];
  denialStyle: (typeof DENIAL_STYLES)[number];
}

export function makeSpec(family: string, rng: Rng): LayoutSpec {
  const titles: Record<string, string> = {};
  for (const [k, opts] of Object.entries(TITLE_OPTIONS)) titles[k] = rng.pick(opts);
  // Sections that share a meaning share one choice index, so a layout is internally consistent.
  const secIdx = rng.int(0, 3);
  const sections: Record<string, string> = {};
  for (const [k, opts] of Object.entries(SECTION_OPTIONS)) sections[k] = opts[rng.chance(0.75) ? secIdx : rng.int(0, 3)]!;
  const labels = Object.fromEntries(Object.entries(LABELS).map(([k, opts]) => [k, rng.pick(opts)])) as LayoutSpec["labels"];
  return {
    family,
    dateFormat: rng.pick(DATE_FORMATS),
    moneyFormat: rng.pick(MONEY_FORMATS),
    sep: rng.pick(SEPARATORS),
    titles,
    sections,
    labels,
    dxStyle: rng.pick(DX_STYLES),
    procStyle: rng.pick(PROC_STYLES),
    billOrder: rng.pick(BILL_ORDERS),
    billSep: rng.pick(BILL_SEPARATORS),
    totalLabel: rng.pick(TOTAL_LABELS),
    historyStyle: rng.pick(HISTORY_STYLES),
    denialStyle: rng.pick(DENIAL_STYLES),
  };
}

// ---- rewriter --------------------------------------------------------------------------------

const US = /(\d{2})\/(\d{2})\/(\d{4})/;
const LONG = new RegExp(`(${MONTHS.join("|")}) (\\d{1,2}), (\\d{4})`);
function toIso(s: string): string | undefined {
  let m = US.exec(s);
  if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  m = LONG.exec(s);
  if (m) return `${m[3]}-${String(MONTHS.indexOf(m[1]!) + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
  return undefined;
}
const toCents = (s: string) => Math.round(Number(s.replace(/[$,]/g, "")) * 100);

export function specRewriter(spec: LayoutSpec): (line: string) => string {
  const L = spec.labels, sep = spec.sep;
  const D = (s: string) => {
    const iso = toIso(s);
    return iso ? formatDate(spec.dateFormat, iso) : s;
  };
  const M = (s: string) => formatMoney(spec.moneyFormat, toCents(s));
  const lab = (label: string, value: string) => `${label}${sep}${value}`;
  const dx = (code: string, desc: string, indent = "") => {
    switch (spec.dxStyle) {
      case "code-first": return `${indent}${code.padEnd(10)}${desc}`;
      case "desc-bracket": return `${indent}- ${desc} [${code}]`;
      case "desc-paren": return `${indent}${desc} (ICD-10 ${code})`;
      case "icd-colon": return `${indent}ICD10 ${code}: ${desc}`;
    }
  };
  const proc = (cpt: string, units: string | undefined, desc: string) => {
    switch (spec.procStyle) {
      case "code-first": return `${cpt.padEnd(8)}${units ? `x${units}  ` : ""}${desc}`;
      case "cpt-dash": return `CPT ${cpt} - ${desc}${units ? ` (qty ${units})` : ""}`;
      case "desc-slash": return `${desc} / ${cpt} / units ${units ?? 1}`;
      case "bracket": return `[${cpt}] ${desc}${units ? ` x${units}` : ""}`;
    }
  };
  const history = (desc: string, code: string, year: string) => {
    switch (spec.historyStyle) {
      case "desc-paren-year": return `${desc} (${code}), since ${year}`;
      case "code-first-since": return `${code} ${desc}, onset ${year}`;
      case "bracket-dx-year": return `${desc} [${code}] dx ${year}`;
    }
  };
  const denial = (region: string) => {
    switch (spec.denialStyle) {
      case "denies-prior": return `Denies prior ${region} injury.`;
      case "no-history-of": return `No history of ${region} injury per patient.`;
      case "negative-for": return `Prior ${region} injury: denied.`;
    }
  };
  const billRow = (f: Record<string, string>) => {
    const widths: Record<string, number> = { date: 11, code: 6, desc: 34, units: 3, amount: 12 };
    const build = (descWidth: number) =>
      spec.billOrder
        .map((k) => {
          const v = k === "desc" ? f[k]!.slice(0, descWidth) : f[k]!;
          return k === "units" ? v.padStart(widths[k]!) : k === "amount" ? v : v.padEnd(k === "desc" ? descWidth : widths[k]!);
        })
        .join(spec.billSep)
        .trimEnd();
    // The description holds no planted fact; it is shortened when a long date or money form needs room.
    let w = widths.desc!;
    let row = build(w);
    while (row.length > 88 && w > 12) row = build(--w);
    return row;
  };
  const billHeader = () => {
    const names: Record<string, string> = { date: "Date", code: "Code", desc: "Description", units: "Qty", amount: "Amount" };
    return billRow(Object.fromEntries(spec.billOrder.map((k) => [k, names[k]!])));
  };

  const rules: [RegExp, (m: RegExpExecArray) => string][] = [
    [/^Patient: (.+)$/, (m) => lab(L.patient, m[1]!)],
    [/^DOB: (\S+)\s+MRN: (\d+)$/, (m) => `${lab(L.dob, D(m[1]!))}   ${lab(L.mrn, m[2]!)}`],
    [/^Date of service: (\S+)\s+Arrival time: (\S+)$/, (m) => `${lab(L.serviceDate, D(m[1]!))}   ${lab(L.arrival, m[2]!)}`],
    [/^Visit date: (.+?)\s+Therapist: (.+)$/, (m) => `${lab(L.serviceDate, D(m[1]!))}   ${lab(L.therapist, m[2]!)}`],
    [/^(?:Visit date|Date of evaluation): (.+)$/, (m) => lab(L.serviceDate, D(m[1]!))],
    [/^Exam date: (.+)$/, (m) => lab(L.examDate, D(m[1]!))],
    [/^Date of injury: (.+)$/, (m) => lab(L.injuryDate, D(m[1]!))],
    [/^Statement date: (.+)$/, (m) => lab(L.statementDate, D(m[1]!))],
    [/^Report date: (.+)$/, (m) => lab(L.reportDate, D(m[1]!))],
    [/^Account number: (.+)$/, (m) => lab(L.account, m[1]!)],
    [/^Attending physician: (.+)$/, (m) => lab(L.attending, m[1]!)],
    [/^Provider: (.+)$/, (m) => lab(L.provider, m[1]!)],
    [/^Interpreting radiologist: (.+)$/, (m) => lab(L.radiologist, m[1]!)],
    [/^Therapist: (.+)$/, (m) => lab(L.therapist, m[1]!)],
    [/^Mechanism: (.+?)\.?$/, (m) => lab(L.mechanism, m[1]!)],
    [/^(?:Injured side|Complaint): (right|left) (knee|shoulder|wrist|ankle)(?: pain)?\.$/, (m) => lab(L.side, `${m[1]} ${m[2]}`)],
    [/^Patient denies any prior injury to the (.+)\.$/, (m) => denial(m[1]!)],
    [/^Hypertension, controlled on lisinopril \(I10\)\.$/, () => history("Hypertension, controlled", "I10", "2015").replace(/, (since|onset) 2015| dx 2015/, "")],
    [/^(.+?) \(([A-Z]\d{2}(?:\.[0-9A-Z]+)?)\), diagnosed (\d{4})\.$/, (m) => history(m[1]!, m[2]!, m[3]!)],
    [/^Dx: ([A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\s{2,}(.+)$/, (m) => dx(m[1]!, m[2]!, "  ")],
    [/^([A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\s{2,}(.+)$/, (m) => dx(m[1]!, m[2]!)],
    [/^(\d{5})\s{2,}(?:x(\d+)\s{2})?(.+)$/, (m) => proc(m[1]!, m[2], m[3]!)],
    [/^DATE\s+CODE\s+DESCRIPTION\s+UNITS\s+AMOUNT$/, () => billHeader()],
    [/^DATE\s+MEDICATION\s+QTY\s+PRESCRIBER\s+AMOUNT$/, () => billRow({ date: "Filled", code: "Qty", desc: "Drug", units: "", amount: "Paid" })],
    [/^(\d{2}\/\d{2}\/\d{4})\s+(\d{5})\s+(.+?)\s+(\d+)\s+(\$[\d,]+\.\d{2})$/, (m) => billRow({ date: D(m[1]!), code: m[2]!, desc: m[3]!, units: m[4]!, amount: M(m[5]!) })],
    // Pharmacy rows reuse the bill column order: the "code" column holds the quantity, the description the drug.
    [/^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s{2,}(\d+)\s{2,}(.+?)\s+(\$[\d,]+\.\d{2})$/, (m) => billRow({ date: D(m[1]!), code: `#${m[3]}`, desc: m[2]!.slice(0, 34), units: "", amount: M(m[5]!) })],
    [/^TOTAL (?:PATIENT )?CHARGES\s+(\$[\d,]+\.\d{2})$/, (m) => `${spec.totalLabel}${sep}${M(m[1]!)}`],
  ];
  return (line) => {
    const trimmed = line.trim();
    if (spec.titles[trimmed]) return spec.titles[trimmed]!;
    if (spec.sections[trimmed] && trimmed === line) return spec.sections[trimmed]!;
    for (const [re, f] of rules) {
      const m = re.exec(line);
      if (m) return f(m);
    }
    return line;
  };
}

/** Families are lettered A, B, C, D. Each gets an independent spec from its own stream. */
export function familySpecs(seed: number, n = 4): LayoutSpec[] {
  const root = new Rng(seed);
  return Array.from({ length: n }, (_, i) => makeSpec(String.fromCharCode(65 + i), root.fork(`layout-family-${i}`)));
}
