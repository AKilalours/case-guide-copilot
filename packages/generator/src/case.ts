import type { Bill, CaseTruth, Citation, Contradiction, DocFormat, DocType, DocumentMeta, Encounter } from "@cgc/schema";
import { GAP_DAYS } from "@cgc/schema";
import { DRUGS, FIRST, LAST, LATERAL, MECHANISMS, PLACES, PROCEDURES, REGIONS, type Region, type Side } from "./catalog.js";
import { DocBuilder, col, rcol } from "./doc.js";
import { rewriter, type Layout } from "./layouts.js";
import { specRewriter, type LayoutSpec } from "./procedural.js";
import { addDays, daysBetween, longDate, money, toDay, fromDay, usDate } from "./dates.js";
import type { Rng } from "./rng.js";

export interface CaseFlags {
  scenario: "motor_vehicle" | "slip_and_fall";
  gap: boolean;
  preExisting: boolean;
  contradiction: boolean;
}

export interface GeneratedCase {
  truth: CaseTruth;
  /** Canonical text of every document, keyed by docId. */
  texts: Record<string, string>;
}

type Kind = "er" | "xray" | "spec" | "mri" | "pt_eval" | "pt";
interface Ev {
  kind: Kind;
  day: number;
  idx: number; // order within its kind
}

const KIND_ORDER: Record<Kind, number> = { er: 0, xray: 1, spec: 2, mri: 3, pt_eval: 4, pt: 5 };
const MAX_STEP = 21;

const EXAM = [
  "Alert and oriented, in mild distress. Paraspinal tenderness to palpation with guarding.",
  "Range of motion reduced by pain. Strength 5/5 except where limited by pain. Sensation intact.",
  "No step-off or deformity. Neurovascular status intact distally. Gait antalgic but steady.",
  "Tenderness over the affected areas without ecchymosis. Reflexes symmetric. No focal deficit.",
];
const HPI = [
  "Patient reports pain began shortly after the incident and has worsened since. Pain is described",
  "as aching and sharp with movement, rated 6 to 8 of 10. Denies loss of bowel or bladder control.",
  "Took over-the-counter medication without relief. Arrived by private vehicle.",
];
const PT_NOTES = [
  "Tolerated session well, reports less stiffness.",
  "Pain 5/10 at start, 3/10 after manual work.",
  "Progressed home exercise program.",
  "Reports flare-up after work shift; reduced load.",
  "Improved range of motion, still guarded at end range.",
  "Good form on stabilization drills.",
];
const STREETS = ["Harbor Ave", "Linden St", "Quarry Rd", "Mercer Blvd", "Oakhurst Dr", "Fallow Ln"];

function listText(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function person(rng: Rng): string {
  return `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
}

function cents(rng: Rng, base: number): number {
  return Math.round((base * (0.92 + rng.next() * 0.16)) / 100) * 100;
}

export interface BuildOptions {
  /** Document template family. "default" is the layout of the dev and held-out sets. */
  layout?: Layout;
  /** Cumulative cut points for text and pdf; the rest are scans. */
  formatCuts?: [number, number];
  /** A procedural layout (unseen-layout evaluation); overrides `layout`. */
  spec?: LayoutSpec;
}

export function buildCase(caseId: string, split: "dev" | "holdout" | "stress" | "layouts", flags: CaseFlags, rng: Rng, opts: BuildOptions = {}): GeneratedCase {
  const layout = opts.layout ?? "default";
  const [cutText, cutPdf] = opts.formatCuts ?? [0.4, 0.75];
  const rw = opts.spec ? specRewriter(opts.spec) : rewriter(layout);
  const layoutName = opts.spec ? `family-${opts.spec.family}` : layout;
  const r = rng.fork("plan");
  const t = rng.fork("text");

  // ---- who, when, what ------------------------------------------------------------------
  const client = person(r);
  const incidentDate = fromDay(toDay("2024-01-01") + r.int(0, 540));
  const incidentYear = Number(incidentDate.slice(0, 4));
  const dob = fromDay(toDay(incidentDate) - r.int(22, 68) * 365 - r.int(0, 364));

  const regions: Region[] = [];
  if (flags.scenario === "motor_vehicle") {
    regions.push("neck");
    if (r.chance(0.7)) regions.push("low_back");
    if (r.chance(0.5)) regions.push(r.pick(["shoulder", "knee", "head", "wrist"] as const));
  } else {
    const primary = r.pick(["low_back", "knee", "wrist", "ankle"] as const);
    regions.push(primary);
    if (r.chance(0.5)) regions.push(r.pick((["low_back", "knee", "wrist", "ankle"] as const).filter((x) => x !== primary)));
    if (r.chance(0.15)) regions.push("head");
  }
  if (flags.preExisting && !regions.some((g) => REGIONS[g].preExisting)) regions.push("low_back");
  const side: Partial<Record<Region, Side>> = {};
  for (const g of regions) if (LATERAL.has(g)) side[g] = r.chance(0.5) ? "right" : "left";
  const ptRegions = regions.filter((g) => g !== "head");

  const icd = (g: Region, initial: boolean) => {
    const x = REGIONS[g].icd(side[g] ?? "right");
    return { code: x.stem + (initial ? "A" : "D"), description: x.description };
  };

  // ---- providers --------------------------------------------------------------------------
  const places = r.sample(PLACES, 5);
  const hospital = `${places[0]} ${r.pick(["Regional Medical Center", "General Hospital", "Community Hospital"])}`;
  const imagingCenter = `${places[1]} Imaging Center`;
  const specFacility = `${places[2]} ${r.pick(["Orthopedic Associates", "Spine and Sports Medicine"])}`;
  const ptFacility = `${places[3]} Physical Therapy`;
  const pharmacy = `${places[4]} Community Pharmacy`;
  const erDoc = `${person(r)}, ${r.pick(["MD", "DO"])}`;
  const radiologist = `${person(r)}, MD`;
  const mriRadiologist = `${person(r)}, MD`;
  const specDoc = `${person(r)}, ${r.pick(["MD", "DO"])}`;
  const therapist = `${person(r)}, PT, DPT`;

  // ---- events -----------------------------------------------------------------------------
  const specCount = r.pick([0, 1, 1, 2, 2, 2, 3, 3]);
  const mriRegion = specCount > 0 && r.chance(0.6) ? regions.find((g) => REGIONS[g].mri) : undefined;
  const ptVisits = r.int(3, 17); // includes the evaluation
  const erOffset = flags.scenario === "motor_vehicle" ? (r.chance(0.8) ? 0 : 1) : r.int(0, 1);

  const evs: Ev[] = [];
  const er = toDay(incidentDate) + erOffset;
  evs.push({ kind: "er", day: er, idx: 0 }, { kind: "xray", day: er, idx: 0 });
  let d = er + r.int(4, 14);
  for (let i = 0; i < specCount; i++) {
    evs.push({ kind: "spec", day: d, idx: i });
    d += r.int(14, 28);
  }
  const spec0 = evs.find((e) => e.kind === "spec");
  if (mriRegion && spec0) evs.push({ kind: "mri", day: spec0.day + r.int(5, 21), idx: 0 });
  let p = spec0 ? spec0.day + r.int(1, 6) : er + r.int(5, 18);
  evs.push({ kind: "pt_eval", day: p, idx: 0 });
  for (let i = 1; i < ptVisits; i++) {
    p += r.int(2, 5);
    evs.push({ kind: "pt", day: p, idx: i - 1 });
  }
  evs.sort((a, b) => a.day - b.day || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.idx - b.idx);

  // Re-space the timeline: every step under GAP_DAYS, except one planted gap in gap cases.
  const uniq = [...new Set(evs.map((e) => e.day))];
  const gapAt = flags.gap ? r.int(Math.max(1, Math.ceil(uniq.length * 0.3)), Math.max(1, Math.floor(uniq.length * 0.8))) : -1;
  const gapLen = r.int(35, 90);
  const remap = new Map<number, number>();
  remap.set(uniq[0]!, uniq[0]!);
  for (let i = 1; i < uniq.length; i++) {
    const step = i === gapAt ? gapLen : Math.min(uniq[i]! - uniq[i - 1]!, MAX_STEP);
    remap.set(uniq[i]!, remap.get(uniq[i - 1]!)! + step);
  }
  for (const e of evs) e.day = remap.get(e.day)!;
  const dayOf = (k: Kind, i = 0) => fromDay(evs.find((e) => e.kind === k && e.idx === i)!.day);

  // ---- contradictions ---------------------------------------------------------------------
  const kinds: Contradiction["kind"][] = [];
  if (flags.contradiction) {
    const avail: Contradiction["kind"][] = ["incident_date", "mechanism"];
    if (regions.some((g) => LATERAL.has(g))) avail.push("laterality");
    if (flags.preExisting) avail.push("prior_history");
    kinds.push(...r.sample(avail, r.chance(0.3) ? 2 : 1));
  }
  const has = (k: Contradiction["kind"]) => kinds.includes(k);
  const mechanism = r.pick(MECHANISMS[flags.scenario]);
  const wrongMechanism = r.pick(MECHANISMS[flags.scenario].filter((m) => m !== mechanism));
  const wrongIncident = addDays(incidentDate, r.pick([-4, -3, -2, -1, 1, 2, 3, 4]));
  const latRegion = regions.find((g) => LATERAL.has(g));
  const target = specCount > 0 ? "spec" : "pt_eval"; // the document that holds the conflicting statement

  // ---- pre-existing ------------------------------------------------------------------------
  const preRegion = flags.preExisting ? regions.find((g) => REGIONS[g].preExisting) : undefined;
  const pre = preRegion ? REGIONS[preRegion].preExisting!(side[preRegion] ?? "right") : undefined;
  const preYear = incidentYear - r.int(2, 9);
  const hypertension = r.chance(0.3);

  // ---- fees and pharmacy --------------------------------------------------------------------
  const fee: Record<string, number> = {};
  for (const [code, x] of Object.entries(PROCEDURES)) fee[code] = cents(r, x.feeCents);
  const erLevel = regions.includes("head") || regions.length >= 3 || r.chance(0.4) ? "99284" : "99283";
  const injection = specCount >= 2 && r.chance(0.35) ? (regions.includes("low_back") ? "64483" : "20552") : undefined;
  const injectionVisit = injection ? r.int(1, specCount - 1) : -1;

  const fills: { date: string; drug: (typeof DRUGS)[number]; prescriber: string }[] = [];
  for (const drug of r.sample(DRUGS, r.int(1, 2))) fills.push({ date: dayOf("er"), drug, prescriber: erDoc });
  for (let i = 0; i < specCount; i++) if (r.chance(0.5)) fills.push({ date: dayOf("spec", i), drug: r.pick(DRUGS), prescriber: specDoc });

  // ---- documents ----------------------------------------------------------------------------
  let docNo = 0;
  const builders: { b: DocBuilder; meta: Omit<DocumentMeta, "pages" | "files" | "format"> }[] = [];
  const newDoc = (type: DocType, provider: string, facility: string, date: string) => {
    const b = new DocBuilder(`D${String(++docNo).padStart(2, "0")}`, rw);
    builders.push({ b, meta: { docId: b.docId, type, provider, facility, date } });
    return b;
  };
  const header = (b: DocBuilder, facility: string, title: string) => {
    b.add(facility.toUpperCase());
    b.add(`${t.int(100, 9800)} ${t.pick(STREETS)}, ${PLACES.find((x) => facility.startsWith(x)) ?? ""}   Tel 555-01${t.int(10, 99)}`);
    b.add(title);
    b.add("");
    b.add(`Patient: ${client}`);
    b.add(`DOB: ${usDate(dob)}   MRN: ${t.int(1000000, 9999999)}`);
  };

  const encounters: Encounter[] = [];
  const contra: Partial<Record<Contradiction["kind"], { a?: { value: string; cite: Citation }; b?: { value: string; cite: Citation } }>> = {};
  const setC = (k: Contradiction["kind"], which: "a" | "b", value: string, cite: Citation) => {
    if (!has(k)) return;
    (contra[k] ??= {})[which] = { value, cite };
  };
  let preCite: Citation | undefined;
  const sideText = (g: Region, flip: boolean) => {
    const s = side[g]!;
    return `${flip ? (s === "right" ? "left" : "right") : s} ${REGIONS[g].label}`;
  };
  const dxLines = (b: DocBuilder, initial: boolean, rs: Region[]) =>
    rs.map((g) => {
      const x = icd(g, initial);
      return { code: x.code, description: x.description, cite: b.add(`${col(x.code, 10)}${x.description}`) };
    });
  const procLine = (b: DocBuilder, cpt: string, units = 1) => ({
    cpt,
    description: PROCEDURES[cpt]!.description,
    units,
    cite: b.add(`${col(cpt, 8)}${units > 1 || cpt.startsWith("97") ? `x${units}  ` : ""}${PROCEDURES[cpt]!.description}`),
  });

  // ER visit
  {
    const date = dayOf("er");
    const b = newDoc("er_visit", erDoc, hospital, date);
    header(b, hospital, "EMERGENCY DEPARTMENT PHYSICIAN RECORD");
    const dateCite = b.add(`Date of service: ${usDate(date)}   Arrival time: ${t.int(10, 23)}:${t.pick(["05", "18", "32", "47"])}`);
    const providerCite = b.add(`Attending physician: ${erDoc}`);
    setC("incident_date", "a", incidentDate, b.add(`Date of injury: ${usDate(incidentDate)}`));
    b.add("");
    b.add("CHIEF COMPLAINT");
    b.para(`Pain in the ${listText(regions.map((g) => REGIONS[g].label))} after ${flags.scenario === "motor_vehicle" ? "a motor vehicle collision" : "a fall"}.`);
    b.add("");
    b.add("HISTORY OF PRESENT ILLNESS");
    setC("mechanism", "a", mechanism, b.add(`Mechanism: ${mechanism}.`));
    for (const g of regions.filter((x) => LATERAL.has(x))) {
      const c = b.add(`Injured side: ${sideText(g, false)}.`);
      if (g === latRegion) setC("laterality", "a", sideText(g, false), c);
    }
    b.para(HPI.join(" "));
    b.add("");
    b.add("PAST MEDICAL HISTORY");
    if (has("prior_history") && preRegion) setC("prior_history", "b", `denies prior ${REGIONS[preRegion].label} injury`, b.add(`Patient denies any prior injury to the ${REGIONS[preRegion].label}.`));
    else b.add("No other pertinent history obtained in the emergency department.");
    if (hypertension) b.add("Hypertension, controlled on lisinopril (I10).");
    b.add("");
    b.add("PHYSICAL EXAM");
    b.para(t.sample(EXAM, 2).join(" "));
    b.add("");
    b.keep(regions.length + 4);
    b.add("DIAGNOSES");
    const diagnoses = dxLines(b, true, regions);
    b.add("");
    b.add("SERVICES");
    const procedures = [procLine(b, erLevel)];
    b.add("");
    b.add("DISPOSITION");
    b.para(`Discharged home in stable condition. Prescribed ${fills.filter((f) => f.date === date).map((f) => f.drug.name).join(" and ")}. Follow up with orthopedics or primary care within one week.`);
    b.add(`Electronically signed: ${erDoc}`);
    encounters.push({ encounterId: "", date, provider: erDoc, facility: hospital, docId: b.docId, dateCite, providerCite, diagnoses, procedures });
  }

  // Imaging report from the ER visit
  const xrayCpts = regions.map((g) => REGIONS[g].xray.cpt);
  {
    const date = dayOf("xray");
    const b = newDoc("imaging_report", radiologist, hospital, date);
    header(b, hospital, "DEPARTMENT OF RADIOLOGY - IMAGING REPORT");
    const dateCite = b.add(`Exam date: ${usDate(date)}`);
    const providerCite = b.add(`Interpreting radiologist: ${radiologist}`);
    b.add(`Ordering physician: ${erDoc}`);
    b.add("");
    b.add("EXAMS");
    const procedures = xrayCpts.map((c) => procLine(b, c));
    b.add("");
    b.add("INDICATION");
    const diagnoses = dxLines(b, true, regions);
    b.add("");
    b.add("FINDINGS");
    for (const g of regions)
      b.para(`${REGIONS[g].label[0]!.toUpperCase()}${REGIONS[g].label.slice(1)}: ${g === "head" ? "No acute intracranial hemorrhage or mass effect." : "No acute fracture or dislocation. Soft tissues unremarkable."}`);
    b.add("");
    b.add("IMPRESSION");
    b.add("No acute osseous abnormality.");
    encounters.push({ encounterId: "", date, provider: radiologist, facility: hospital, docId: b.docId, dateCite, providerCite, diagnoses, procedures });
  }

  // Specialist notes
  for (let i = 0; i < specCount; i++) {
    const date = dayOf("spec", i);
    const b = newDoc("specialist_note", specDoc, specFacility, date);
    header(b, specFacility, i === 0 ? "NEW PATIENT CONSULTATION" : "FOLLOW-UP VISIT");
    const dateCite = b.add(`Visit date: ${longDate(date)}`);
    const providerCite = b.add(`Provider: ${specDoc}`);
    if (i === 0) {
      b.add(`Referred by: ${erDoc}`);
      const wrong = has("incident_date") && target === "spec";
      const c = b.add(`Date of injury: ${longDate(wrong ? wrongIncident : incidentDate)}`);
      if (wrong) setC("incident_date", "b", wrongIncident, c);
      b.add("");
      b.add("HISTORY");
      const wm = has("mechanism") && target === "spec";
      const mc = b.add(`Mechanism: ${wm ? wrongMechanism : mechanism}.`);
      if (wm) setC("mechanism", "b", wrongMechanism, mc);
      for (const g of regions.filter((x) => LATERAL.has(x))) {
        const flip = has("laterality") && target === "spec" && g === latRegion;
        const c2 = b.add(`Complaint: ${sideText(g, flip)} pain.`);
        if (flip) setC("laterality", "b", sideText(g, true), c2);
      }
      b.para("Patient presents for evaluation after an emergency department visit. Reports persistent pain limiting work and sleep, with stiffness worst in the morning.");
      b.add("");
      b.add("PAST MEDICAL HISTORY");
      if (pre) {
        preCite = b.add(`${pre.description} (${pre.code}), diagnosed ${preYear}.`);
        setC("prior_history", "a", `${pre.code} diagnosed ${preYear}`, preCite);
      } else b.add("No prior injuries to the affected areas reported.");
      if (hypertension) b.add("Hypertension, controlled on lisinopril (I10).");
    } else {
      b.add("");
      b.add("INTERVAL HISTORY");
      b.para(t.pick(["Partial improvement with therapy. Pain persists with prolonged sitting and lifting.", "Slow progress. Continues to report pain with overhead activity and at night."]));
    }
    b.add("");
    b.keep(regions.length + 5);
    b.add("ASSESSMENT");
    const diagnoses = dxLines(b, i === 0, regions);
    b.add("");
    b.add("PROCEDURES");
    const procedures = [procLine(b, i === 0 ? r.pick(["99203", "99204"]) : r.pick(["99213", "99214"]))];
    if (i === injectionVisit && injection) procedures.push(procLine(b, injection));
    b.add("");
    b.add("PLAN");
    b.para(i === 0 && mriRegion ? `Order MRI of the ${REGIONS[mriRegion].label}. Continue physical therapy 2-3 times per week.` : "Continue physical therapy and home exercise. Return in 3 to 4 weeks.");
    b.add(`Signed: ${specDoc}`);
    encounters.push({ encounterId: "", date, provider: specDoc, facility: specFacility, docId: b.docId, dateCite, providerCite, diagnoses, procedures });
  }

  // MRI report
  if (mriRegion) {
    const date = dayOf("mri");
    const m = REGIONS[mriRegion].mri!;
    const b = newDoc("imaging_report", mriRadiologist, imagingCenter, date);
    header(b, imagingCenter, "MRI REPORT");
    const dateCite = b.add(`Exam date: ${usDate(date)}`);
    const providerCite = b.add(`Interpreting radiologist: ${mriRadiologist}`);
    b.add(`Ordering physician: ${specDoc}`);
    b.add("");
    b.add("EXAM");
    const procedures = [procLine(b, m.cpt)];
    b.add("");
    b.add("INDICATION");
    const diagnoses = dxLines(b, true, [mriRegion]);
    b.add("");
    b.add("FINDINGS");
    b.para("Soft tissue edema consistent with recent strain. No high-grade tear. No acute fracture. Alignment preserved.");
    b.add("");
    b.add("IMPRESSION");
    b.add("Findings consistent with sprain/strain. Clinical correlation recommended.");
    encounters.push({ encounterId: "", date, provider: mriRadiologist, facility: imagingCenter, docId: b.docId, dateCite, providerCite, diagnoses, procedures });
  }

  // PT evaluation
  const ptProcs: { date: string; cpt: string; units: number }[] = [];
  {
    const date = dayOf("pt_eval");
    const b = newDoc("pt_note", therapist, ptFacility, date);
    header(b, ptFacility, "PHYSICAL THERAPY INITIAL EVALUATION");
    const dateCite = b.add(`Date of evaluation: ${usDate(date)}`);
    const providerCite = b.add(`Therapist: ${therapist}`);
    b.add(`Referring provider: ${specCount > 0 ? specDoc : erDoc}`);
    const wrong = has("incident_date") && target === "pt_eval";
    const c = b.add(`Date of injury: ${usDate(wrong ? wrongIncident : incidentDate)}`);
    if (wrong) setC("incident_date", "b", wrongIncident, c);
    b.add("");
    b.add("SUBJECTIVE");
    const wm = has("mechanism") && target === "pt_eval";
    const mc = b.add(`Mechanism: ${wm ? wrongMechanism : mechanism}.`);
    if (wm) setC("mechanism", "b", wrongMechanism, mc);
    for (const g of ptRegions.filter((x) => LATERAL.has(x))) {
      const flip = has("laterality") && target === "pt_eval" && g === latRegion;
      const c2 = b.add(`Complaint: ${sideText(g, flip)} pain.`);
      if (flip) setC("laterality", "b", sideText(g, true), c2);
    }
    b.para("Patient reports difficulty with sitting longer than 30 minutes, lifting, and sleeping. Goal is to return to full work duties.");
    b.add("");
    b.add("MEDICAL HISTORY");
    if (pre && specCount === 0) {
      preCite = b.add(`${pre.description} (${pre.code}), diagnosed ${preYear}.`);
      setC("prior_history", "a", `${pre.code} diagnosed ${preYear}`, preCite);
    } else b.add("Medical history reviewed; see referral records.");
    b.add("");
    b.add("OBJECTIVE");
    b.para(t.sample(EXAM, 2).join(" "));
    b.add("");
    b.keep(ptRegions.length + 6);
    b.add("ASSESSMENT");
    const diagnoses = dxLines(b, false, ptRegions);
    b.add("");
    b.add("SERVICES");
    const evalCode = r.pick(["97161", "97162"]);
    const procedures = [procLine(b, evalCode), procLine(b, "97110", 1)];
    b.add("");
    b.add("PLAN");
    b.add("Frequency 2-3 times per week for 6 to 8 weeks.");
    b.add(`Signed: ${therapist}`);
    for (const x of procedures) ptProcs.push({ date, cpt: x.cpt, units: x.units });
    encounters.push({ encounterId: "", date, provider: therapist, facility: ptFacility, docId: b.docId, dateCite, providerCite, diagnoses, procedures });
  }

  // PT daily notes, up to 8 visits per document
  const visits = ptVisits - 1;
  for (let start = 0; start < visits; start += 8) {
    const first = dayOf("pt", start);
    const b = newDoc("pt_note", therapist, ptFacility, first);
    header(b, ptFacility, "PHYSICAL THERAPY DAILY NOTES");
    b.add("");
    for (let v = start; v < Math.min(visits, start + 8); v++) {
      const date = dayOf("pt", v);
      const units: [string, number][] = [["97110", r.int(1, 3)]];
      const mt = r.int(0, 2);
      if (mt) units.push(["97140", mt]);
      if (r.chance(0.5)) units.push(["97014", 1]);
      b.keep(ptRegions.length + units.length + 3);
      const dateCite = b.add(`Visit date: ${usDate(date)}   Therapist: ${therapist}`);
      const diagnoses = ptRegions.map((g) => {
        const x = icd(g, false);
        return { code: x.code, description: x.description, cite: b.add(`Dx: ${col(x.code, 10)}${x.description}`) };
      });
      const procedures = units.map(([c, u]) => procLine(b, c, u));
      b.add(`Note: ${t.pick(PT_NOTES)}`);
      b.add("");
      for (const x of procedures) ptProcs.push({ date, cpt: x.cpt, units: x.units });
      encounters.push({ encounterId: "", date, provider: therapist, facility: ptFacility, docId: b.docId, dateCite, providerCite: dateCite, diagnoses, procedures });
    }
  }

  // Pharmacy record
  const bills: Bill[] = [];
  {
    fills.sort((a, b) => a.date.localeCompare(b.date));
    const date = addDays(fills[fills.length - 1]!.date, r.int(1, 10));
    const b = newDoc("pharmacy_record", pharmacy, pharmacy, date);
    header(b, pharmacy, "PATIENT MEDICATION HISTORY");
    b.add(`Report date: ${usDate(date)}`);
    b.add("");
    b.add(`${col("DATE", 12)}${col("MEDICATION", 28)}${col("QTY", 5)}${col("PRESCRIBER", 24)}${rcol("AMOUNT", 10)}`);
    const lines = fills.map((f) => ({
      date: f.date,
      code: "RX",
      description: `${f.drug.name} #${f.drug.qty}`,
      amountCents: f.drug.cents,
      cite: b.add(`${col(usDate(f.date), 12)}${col(f.drug.name, 28)}${col(String(f.drug.qty), 5)}${col(f.prescriber, 24)}${rcol(money(f.drug.cents), 10)}`),
    }));
    const total = lines.reduce((s, l) => s + l.amountCents, 0);
    b.add("");
    const totalCite = b.add(`${col("TOTAL PATIENT CHARGES", 69)}${rcol(money(total), 10)}`);
    bills.push({ docId: b.docId, facility: pharmacy, lines, totalCents: total, totalCite });
  }

  // Itemized bills, one per billing facility
  const billDoc = (facility: string, items: { date: string; cpt: string; units: number }[]) => {
    const last = items.reduce((m, x) => (x.date > m ? x.date : m), items[0]!.date);
    const date = addDays(last, r.int(7, 21));
    const b = newDoc("itemized_bill", facility, facility, date);
    header(b, facility, "ITEMIZED STATEMENT OF CHARGES");
    b.add(`Account number: ${t.int(10000000, 99999999)}`);
    b.add(`Statement date: ${usDate(date)}`);
    b.add("");
    b.add(`${col("DATE", 12)}${col("CODE", 8)}${col("DESCRIPTION", 43)}${rcol("UNITS", 5)}${rcol("AMOUNT", 12)}`);
    const lines = items.map((x) => {
      const amount = fee[x.cpt]! * x.units;
      const desc = PROCEDURES[x.cpt]!.description;
      return {
        date: x.date,
        code: x.cpt,
        description: desc,
        amountCents: amount,
        cite: b.add(`${col(usDate(x.date), 12)}${col(x.cpt, 8)}${col(desc, 43)}${rcol(String(x.units), 5)}${rcol(money(amount), 12)}`),
      };
    });
    const total = lines.reduce((s, l) => s + l.amountCents, 0);
    b.add("");
    const totalCite = b.add(`${col("TOTAL CHARGES", 68)}${rcol(money(total), 12)}`);
    b.add("Please remit payment within 30 days. Questions: billing office, 555-0100.");
    bills.push({ docId: b.docId, facility, lines, totalCents: total, totalCite });
  };
  const encProcs = (fac: string) =>
    encounters.filter((e) => e.facility === fac).flatMap((e) => e.procedures.map((x) => ({ date: e.date, cpt: x.cpt, units: x.units })));
  billDoc(hospital, encProcs(hospital));
  if (mriRegion) billDoc(imagingCenter, encProcs(imagingCenter));
  if (specCount > 0) billDoc(specFacility, encProcs(specFacility));
  billDoc(ptFacility, ptProcs);

  // ---- assemble truth -------------------------------------------------------------------------
  const fmt = rng.fork("format");
  const documents: DocumentMeta[] = builders.map(({ b, meta }) => {
    const roll = fmt.next();
    const format: DocFormat = roll < cutText ? "text" : roll < cutPdf ? "pdf" : "scan";
    const files =
      format === "text"
        ? [`docs/${b.docId}.txt`]
        : format === "pdf"
          ? [`docs/${b.docId}.pdf`]
          : [`docs/${b.docId}.pdf`, ...Array.from({ length: b.pages }, (_, i) => `docs/${b.docId}-p${i + 1}.png`)];
    return { ...meta, format, pages: b.pages, files };
  });

  encounters.sort((a, b) => a.date.localeCompare(b.date) || a.docId.localeCompare(b.docId) || a.dateCite.page - b.dateCite.page || a.dateCite.line - b.dateCite.line);
  encounters.forEach((e, i) => (e.encounterId = `E${String(i + 1).padStart(2, "0")}`));

  const dates = [...new Set(encounters.map((e) => e.date))].sort();
  const treatmentGaps = [];
  for (let i = 1; i < dates.length; i++) {
    const days = daysBetween(dates[i - 1]!, dates[i]!);
    if (days >= GAP_DAYS) treatmentGaps.push({ from: dates[i - 1]!, to: dates[i]!, days });
  }

  const contradictions: Contradiction[] = kinds.map((k) => {
    const c = contra[k];
    if (!c?.a || !c.b) throw new Error(`${caseId}: contradiction ${k} not fully planted`);
    return { kind: k, a: c.a, b: c.b };
  });

  const truth: CaseTruth = {
    caseId,
    split,
    scenario: flags.scenario,
    incidentDate,
    client: { name: client, dob },
    documents,
    encounters,
    bills,
    specialsTotalCents: bills.reduce((s, b) => s + b.totalCents, 0),
    treatmentGaps,
    preExisting: pre && preCite ? [{ code: pre.code, description: pre.description, diagnosedYear: preYear, cite: preCite }] : [],
    contradictions,
    ...(layoutName === "default" ? {} : { layout: layoutName }),
  };
  const texts: Record<string, string> = {};
  for (const { b } of builders) texts[b.docId] = b.text();
  return { truth, texts };
}
