/**
 * Alternative document layouts for the stress set. Each layout rewrites lines produced in the default
 * layout into another template's wording, date and money formats, keeping every value and every line
 * position, so ground-truth citations stay exact. The default layout is the identity.
 *
 * Layout "q": abbreviated clinical labels (DOS, DOI, MOI), dates like 02-Apr-2025, pipe-separated bills,
 *             amounts without a dollar sign, codes after the description in brackets.
 * Layout "r": spelled-out labels (Encounter date, Seen by), ISO dates, code-first history lines,
 *             reordered bill columns with "USD 1450.00" amounts.
 */
export type Layout = "default" | "q" | "r";
export type Rewrite = (line: string) => string;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const US = /(\d{2})\/(\d{2})\/(\d{4})/;
const LONG = new RegExp(`(${MONTHS.join("|")}) (\\d{1,2}), (\\d{4})`);
const MONEY = /\$([\d,]+\.\d{2})/;

function toIso(s: string): string | undefined {
  let m = US.exec(s);
  if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  m = LONG.exec(s);
  if (m) return `${m[3]}-${String(MONTHS.indexOf(m[1]!) + 1).padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
  return undefined;
}
/** 02-Apr-2025 */
export const qDate = (iso: string) => `${iso.slice(8, 10)}-${MON[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;
/** 2025-04-02 */
export const rDate = (iso: string) => iso;
/** Date forms the stress layouts print, for citation checks. */
export const layoutDateForms = (iso: string) => [qDate(iso), rDate(iso)];
/** Money forms the stress layouts print: 1,450.00 and USD 1450.00. */
export const layoutMoneyForms = (cents: number) => {
  const plain = (cents / 100).toFixed(2);
  return [plain.replace(/\B(?=(\d{3})+(?!\d))/g, ","), `USD ${plain}`];
};

const TITLES: Record<string, [string, string]> = {
  "EMERGENCY DEPARTMENT PHYSICIAN RECORD": ["ED PROVIDER NOTE", "Urgent and Emergency Care - Visit Summary"],
  "DEPARTMENT OF RADIOLOGY - IMAGING REPORT": ["DIAGNOSTIC IMAGING RESULT", "Imaging Results"],
  "NEW PATIENT CONSULTATION": ["ORTHO NEW PT EVAL", "Initial Office Visit"],
  "FOLLOW-UP VISIT": ["ORTHO RECHECK", "Return Office Visit"],
  "MRI REPORT": ["MR STUDY RESULT", "Magnetic Resonance Imaging Results"],
  "PHYSICAL THERAPY INITIAL EVALUATION": ["PT INITIAL EVAL", "Rehabilitation Services - Evaluation"],
  "PHYSICAL THERAPY DAILY NOTES": ["PT TREATMENT LOG", "Rehabilitation Services - Visit Notes"],
  "PATIENT MEDICATION HISTORY": ["RX FILL HISTORY", "Prescription Fill Record"],
  "ITEMIZED STATEMENT OF CHARGES": ["PATIENT LEDGER", "Detail of Charges"],
};
const SECTIONS: Record<string, [string, string]> = {
  "CHIEF COMPLAINT": ["CC", "Reason for visit"],
  "HISTORY OF PRESENT ILLNESS": ["HPI", "History"],
  "PAST MEDICAL HISTORY": ["PMHx", "Prior conditions"],
  "MEDICAL HISTORY": ["PMHx", "Prior conditions"],
  "PHYSICAL EXAM": ["PE", "Examination"],
  DIAGNOSES: ["Dx (ICD-10)", "Problems addressed"],
  ASSESSMENT: ["Impression / Dx", "Problems addressed"],
  INDICATION: ["Clinical indication", "Reason for study"],
  SERVICES: ["Charges captured", "Services rendered"],
  PROCEDURES: ["Performed today", "Services rendered"],
  EXAMS: ["Studies", "Studies performed"],
  EXAM: ["Study", "Study performed"],
  DISPOSITION: ["Dispo", "Discharge"],
  FINDINGS: ["Findings", "Results"],
  IMPRESSION: ["Conclusion", "Summary"],
  PLAN: ["Plan", "Next steps"],
  HISTORY: ["HPI", "History"],
  "INTERVAL HISTORY": ["Interval hx", "Since last visit"],
  SUBJECTIVE: ["S:", "Patient report"],
  OBJECTIVE: ["O:", "Measurements"],
};

export function rewriter(layout: Layout): Rewrite {
  if (layout === "default") return (l) => l;
  const q = layout === "q";
  const D = (s: string) => {
    const iso = toIso(s);
    return iso ? (q ? qDate(iso) : rDate(iso)) : s;
  };
  const amt = (s: string) => {
    const m = MONEY.exec(s);
    if (!m) return s;
    return q ? m[1]! : `USD ${m[1]!.replace(/,/g, "")}`;
  };
  const pick = (pair: [string, string]) => (q ? pair[0] : pair[1]);
  const rules: [RegExp, (m: RegExpExecArray) => string][] = [
    [/^Patient: (.+)$/, (m) => (q ? `Pt name: ${m[1]}` : `PATIENT ${m[1]!.toUpperCase()}`)],
    [/^DOB: (\S+)\s+MRN: (\d+)$/, (m) => (q ? `DOB ${D(m[1]!)}  MRN# ${m[2]}` : `Birth date ${D(m[1]!)} | Record ${m[2]}`)],
    [/^Date of service: (\S+)\s+Arrival time: (\S+)$/, (m) => (q ? `DOS: ${D(m[1]!)}  Arrived: ${m[2]}` : `Encounter date: ${D(m[1]!)} (arrival ${m[2]})`)],
    [/^Visit date: (.+?)\s+Therapist: (.+)$/, (m) => (q ? `DOS ${D(m[1]!)} - ${m[2]}` : `Encounter date: ${D(m[1]!)} | Seen by: ${m[2]}`)],
    [/^(?:Visit date|Date of evaluation): (.+)$/, (m) => (q ? `DOS: ${D(m[1]!)}` : `Encounter date: ${D(m[1]!)}`)],
    [/^Exam date: (.+)$/, (m) => (q ? `Study date: ${D(m[1]!)}` : `Performed: ${D(m[1]!)}`)],
    [/^Date of injury: (.+)$/, (m) => (q ? `DOI: ${D(m[1]!)}` : `Injury date: ${D(m[1]!)}`)],
    [/^Statement date: (.+)$/, (m) => (q ? `Stmt date: ${D(m[1]!)}` : `Statement issued: ${D(m[1]!)}`)],
    [/^Report date: (.+)$/, (m) => (q ? `Printed: ${D(m[1]!)}` : `Report generated: ${D(m[1]!)}`)],
    [/^(?:Attending physician|Provider): (.+)$/, (m) => (q ? `Rendering provider: ${m[1]}` : `Seen by: ${m[1]}`)],
    [/^Interpreting radiologist: (.+)$/, (m) => (q ? `Read by: ${m[1]}` : `Radiologist: ${m[1]}`)],
    [/^Therapist: (.+)$/, (m) => (q ? `Treating PT: ${m[1]}` : `Seen by: ${m[1]}`)],
    [/^Mechanism: (.+?)\.?$/, (m) => (q ? `MOI: ${m[1]}` : `How it happened: ${m[1]}`)],
    [/^(?:Injured side|Complaint): (right|left) (knee|shoulder|wrist|ankle)(?: pain)?\.$/, (m) => (q ? `Side: ${m[1]} ${m[2]}` : `Affected: ${m[1]} ${m[2]}`)],
    [/^Patient denies any prior injury to the (.+)\.$/, (m) => (q ? `Denies prior ${m[1]} injury.` : `No previous ${m[1]} injury per patient.`)],
    [/^Hypertension, controlled on lisinopril \(I10\)\.$/, () => (q ? "HTN on lisinopril [I10]" : "I10 Hypertension - controlled")],
    [/^(.+?) \(([A-Z]\d{2}(?:\.[0-9A-Z]+)?)\), diagnosed (\d{4})\.$/, (m) => (q ? `${m[1]} [${m[2]}] since ${m[3]}` : `${m[2]} ${m[1]} - onset ${m[3]}`)],
    [/^Dx: ([A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\s{2,}(.+)$/, (m) => (q ? `  - ${m[2]} [${m[1]}]` : `  ${m[2]} (ICD ${m[1]})`)],
    [/^([A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\s{2,}(.+)$/, (m) => (q ? `- ${m[2]} [${m[1]}]` : `${m[2]} (ICD ${m[1]})`)],
    [/^(\d{5})\s{2,}(?:x(\d+)\s{2})?(.+)$/, (m) => (q ? `CPT ${m[1]} - ${m[3]}${m[2] ? ` (qty ${m[2]})` : ""}` : `${m[3]} / ${m[1]} / units ${m[2] ?? 1}`)],
    [/^DATE\s+CODE\s+DESCRIPTION\s+UNITS\s+AMOUNT$/, () => (q ? "Svc date    | CPT   | Description                         | Qty | Charge" : "CPT    DESCRIPTION                          SERVICE DATE  UNITS  AMOUNT")],
    [/^DATE\s+MEDICATION\s+QTY\s+PRESCRIBER\s+AMOUNT$/, () => (q ? "Filled      | Drug                     | Qty | Prescriber             | Paid" : "DRUG                       QTY  FILL DATE   PRESCRIBER               AMOUNT")],
    [/^(\d{2}\/\d{2}\/\d{4})\s+(\d{5})\s+(.+?)\s+(\d+)\s+(\$[\d,]+\.\d{2})$/, (m) => (q ? `${D(m[1]!)} | ${m[2]} | ${m[3]!.padEnd(35)} | ${m[4]!.padStart(3)} | ${amt(m[5]!)}` : `${m[2]}  ${m[3]!.padEnd(36)} ${D(m[1]!)}  ${m[4]!.padStart(5)}  ${amt(m[5]!)}`)],
    [/^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s{2,}(\d+)\s{2,}(.+?)\s+(\$[\d,]+\.\d{2})$/, (m) => (q ? `${D(m[1]!)} | ${m[2]!.padEnd(24)} | ${m[3]!.padStart(3)} | ${m[4]!.padEnd(22)} | ${amt(m[5]!)}` : `${m[2]!.padEnd(26)} ${m[3]!.padStart(3)}  ${D(m[1]!)}  ${m[4]!.padEnd(24)} ${amt(m[5]!)}`)],
    [/^TOTAL (?:PATIENT )?CHARGES\s+(\$[\d,]+\.\d{2})$/, (m) => (q ? `Balance due: ${amt(m[1]!)}` : `TOTAL ${amt(m[1]!)}`)],
  ];
  return (line) => {
    const trimmed = line.trim();
    if (TITLES[trimmed]) return pick(TITLES[trimmed]!);
    if (SECTIONS[trimmed] && trimmed === line) return pick(SECTIONS[trimmed]!);
    for (const [re, f] of rules) {
      const m = re.exec(line);
      if (m) return f(m);
    }
    return line;
  };
}
