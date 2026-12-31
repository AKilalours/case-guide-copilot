import { CaseResult, GAP_DAYS, type ChronologyEntry, type EmittedCitation, type ExtractedBill, type SourceCite } from "@cgc/schema";
import { ingest, loadCase } from "./ingest.js";
import { isRelated, LocalModel, repairLine, DEFAULT_LLM, type LlmOptions } from "./llm.js";
import { CPT_RE, extractFacts, fold, parseDate, parseMoney, validIcd, type DocFacts } from "./rules.js";
import { claims, extractWithProfile, loadProfiles } from "./profiles.js";
import { readWithModel } from "./fallback.js";
import { amountsOn, datesOn } from "./values.js";

/**
 * rules, rules+llm: PR B, unchanged.
 * option1: built-in rules plus source profiles. No model.
 * option2: built-in rules, model line repair, model fallback for documents nothing else can read.
 * combined: built-in rules, source profiles where they read more, model line repair and fallback.
 */
export type Config = "rules" | "rules+llm" | "option1" | "option2" | "combined";
export interface RunOptions {
  config: Config;
  ocrCacheDir?: string;
  llm?: LlmOptions;
  /** Folder of source profiles (YAML), used by option1 and combined. */
  profilesDir?: string;
}
const USES_MODEL: Config[] = ["rules+llm", "option2", "combined"];
const USES_PROFILES: Config[] = ["option1", "combined"];
const USES_FALLBACK: Config[] = ["option2", "combined"];

/** How much a reader got out of a document: visits, codes, bill lines, totals, history entries. */
const factCount = (f: DocFacts) =>
  f.visits.reduce((n, v) => n + 1 + v.diagnoses.length + v.procedures.length, 0) + (f.bill ? f.bill.lines.length + (f.bill.total ? 1 : 0) : 0) + f.history.length;

/** The built-in rules read nothing useful from this document. */
const readNothing = (f: DocFacts) => f.type === "unknown" || (f.bill ? f.bill.lines.length === 0 && !f.bill.total : f.visits.length === 0);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dateForms = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return [`${m}/${d}/${y}`, `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`];
};
const money = (c: number) => `$${(c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/**
 * Does the cited line support the value? OCR-confusable characters are folded on both sides.
 * `generic` (documents read by a profile or the model fallback) also accepts dates and amounts in
 * other printed formats, compared by value: the date or amount must be on the line, not just similar.
 */
export function grounded(field: EmittedCitation["field"], value: string, quote: string, generic = false): boolean {
  if (generic) {
    const date = (iso: string) => datesOn(quote).has(iso) || dateForms(iso).some((f) => fold(quote).includes(fold(f)));
    switch (field) {
      case "date":
        return date(value);
      case "bill_line": {
        const [d, , amount] = value.split("|");
        return date(d!) && amountsOn(quote).has(Number(amount));
      }
      case "bill_total":
        return amountsOn(quote).has(Number(value));
      case "contradiction":
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return date(value);
    }
  }
  const q = fold(quote);
  const has = (s: string) => q.includes(fold(s));
  switch (field) {
    case "date":
      return dateForms(value).some(has);
    case "bill_line": {
      const [date, , amount] = value.split("|");
      return dateForms(date!).some(has) && has(money(Number(amount)));
    }
    case "bill_total":
      return has(money(Number(value)));
    case "contradiction":
      return /^\d{4}-\d{2}-\d{2}$/.test(value) ? dateForms(value).some(has) : has(value);
    case "diagnosis":
    case "procedure":
    case "pre_existing":
      return codeOnLine(value, quote);
    default:
      return has(value);
  }
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

/**
 * A code is supported if one whole token on the line equals it after OCR folding
 * ($ or § for S, O for 0, I or l for 1, doubled letters, hyphen for dot). No other tolerance:
 * a changed digit is a different code.
 */
export function codeOnLine(code: string, quote: string): boolean {
  const norm = (t: string) => fold(t.replace(/^[^A-Za-z0-9$§]+|[^A-Za-z0-9]+$/g, "").replace(/^([^.]{3})[-,]/, "$1."));
  const want = norm(code);
  return quote.split(/\s+/).some((t) => norm(t) === want);
}

/** Token overlap of two facility names; OCR headers are often slightly damaged. */
function sameFacility(a: string, b: string): boolean {
  const A = new Set(a.toUpperCase().split(/\s+/).filter((w) => w.length > 2));
  const B = new Set(b.toUpperCase().split(/\s+/).filter((w) => w.length > 2));
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / Math.max(1, Math.min(A.size, B.size)) >= 0.6;
}

const REGION_TERMS: Record<string, RegExp> = {
  neck: /cervical|neck/i,
  "low back": /lumbar|lumbosacral|low(er)? back/i,
  knee: /knee/i,
  shoulder: /shoulder/i,
  wrist: /wrist/i,
  ankle: /ankle/i,
};

export async function runCase(caseDir: string, opts: RunOptions): Promise<CaseResult> {
  const input = await loadCase(caseDir);
  const model = USES_MODEL.includes(opts.config) ? new LocalModel({ ...DEFAULT_LLM, ...opts.llm }) : undefined;
  const profiles = USES_PROFILES.includes(opts.config) ? await loadProfiles(opts.profilesDir) : [];
  const docs: DocFacts[] = [];
  type Via = "rules" | "llm";
  /** Items that came from the model: line repairs (PR B) and everything the fallback read. */
  const viaLlm = new WeakSet<object>();
  /** Documents read by a profile or by the model fallback; their citations use the generic value check. */
  const generic = new Set<string>();
  const readBy: Record<string, string> = {};
  for (const d of input.documents) {
    const doc = await ingest(caseDir, d, opts.ocrCacheDir);
    // 1. Built-in rules. 2. A source profile whose titles match, if it reads strictly more facts than the
    //    rules (titles are shared between sources, so the profile that reads the most wins; first file
    //    on a tie). 3. The model fallback, only if neither read anything.
    let facts = extractFacts(doc);
    readBy[doc.docId] = "rules";
    let best = factCount(facts);
    for (const { file, profile } of profiles) {
      const kind = claims(profile, doc);
      if (!kind) continue;
      const f = extractWithProfile(doc, profile, kind);
      const n = factCount(f);
      if (n > best) {
        best = n;
        facts = f;
        readBy[doc.docId] = `profile:${file}`;
      }
    }
    if (readBy[doc.docId] !== "rules") generic.add(doc.docId);
    else if (model && USES_FALLBACK.includes(opts.config) && readNothing(facts)) {
      const f = await readWithModel(model, doc);
      if (f) {
        for (const v of f.visits) for (const x of [...v.diagnoses, ...v.procedures]) viaLlm.add(x);
        for (const x of f.bill?.lines ?? []) viaLlm.add(x);
        facts = f;
        generic.add(doc.docId);
        readBy[doc.docId] = "fallback";
      }
    }
    docs.push(facts);
  }

  const emitted: EmittedCitation[] = [];
  const dropped: CaseResult["dropped"] = [];
  /** Record a claim and return whether its citation holds. */
  const check = (field: EmittedCitation["field"], value: string, cite: SourceCite) => {
    const ok = grounded(field, value, cite.quote, generic.has(cite.docId));
    emitted.push({ field, value, cite, grounded: ok });
    if (!ok) dropped.push({ field, value, reason: `cited line ${cite.docId} p${cite.page} l${cite.line} does not contain the value` });
    return ok;
  };

  // ---- hard fields: lines the rules could not parse -----------------------------------------
  if (model) {
    for (const f of docs)
      for (const u of f.unparsed) {
        const r = await repairLine(model, u.expect, u.cite.quote);
        if (!r?.code) continue;
        const code = r.code.trim().toUpperCase();
        if (u.expect === "diagnosis" && validIcd(code) && f.visits[u.visitIdx]) {
          const item = { code, description: "", cite: u.cite };
          viaLlm.add(item);
          f.visits[u.visitIdx]!.diagnoses.push(item);
        } else if (u.expect === "procedure" && /^\d{5}$/.test(code) && f.visits[u.visitIdx]) {
          const item = { code, units: r.units ?? 1, description: "", cite: u.cite };
          viaLlm.add(item);
          f.visits[u.visitIdx]!.procedures.push(item);
        } else if (u.expect === "bill_line" && f.bill && r.date && r.amount) {
          const d = parseDate(r.date);
          const amt = parseMoney(r.amount.startsWith("$") ? r.amount : `$${r.amount}`);
          if (d && amt !== undefined && CPT_RE.test(code)) {
            const item = { date: d.iso, code, units: r.units ?? 1, amountCents: amt, cite: u.cite };
            viaLlm.add(item);
            f.bill.lines.push(item);
          }
        }
      }
  }
  const via = (o: object): Via => (viaLlm.has(o) ? "llm" : "rules");

  // ---- bills ---------------------------------------------------------------------------------
  const bills: ExtractedBill[] = [];
  for (const f of docs) {
    if (!f.bill) continue;
    const lines = f.bill.lines
      .filter((l) => check("bill_line", `${l.date}|${l.code}|${l.amountCents}`, l.cite))
      .map((l) => ({ ...l, via: via(l) }));
    const total = f.bill.total && check("bill_total", String(f.bill.total.cents), f.bill.total.cite) ? f.bill.total : undefined;
    bills.push({ docId: f.docId, facility: f.facility, kind: f.bill.kind, lines, totalCents: total?.cents ?? null, totalCite: total?.cite ?? null });
  }

  // ---- chronology ----------------------------------------------------------------------------
  const entries: ChronologyEntry[] = [];
  for (const f of docs) {
    if (f.type === "unknown" || f.bill) continue;
    for (const v of f.visits) {
      const okDate = check("date", v.date, v.dateCite);
      const okProv = check("provider", v.provider, v.providerCite);
      const diagnoses = v.diagnoses.filter((d) => check("diagnosis", d.code, d.cite)).map((d) => ({ ...d, via: via(d) }));
      const procedures = v.procedures.filter((p) => check("procedure", p.code, p.cite)).map((p) => ({ ...p, via: via(p) }));
      if (!okDate || !okProv) {
        dropped.push({ field: "entry", value: `${f.docId} ${v.date}`, reason: "entry date or provider citation did not hold" });
        continue;
      }
      const codes = new Set(procedures.map((p) => p.code));
      const costLines = bills
        .filter((b) => b.kind === "itemized_bill" && sameFacility(b.facility, f.facility))
        .flatMap((b) => b.lines)
        .filter((l) => l.date === v.date && codes.has(l.code));
      entries.push({
        entryId: "",
        date: v.date,
        docId: f.docId,
        docType: f.type,
        facility: f.facility,
        provider: v.provider,
        dateCite: v.dateCite,
        providerCite: v.providerCite,
        diagnoses,
        procedures,
        costCents: costLines.length ? costLines.reduce((s, l) => s + l.amountCents, 0) : null,
        costCites: costLines.map((l) => l.cite),
      });
    }
  }
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.docId.localeCompare(b.docId) || a.dateCite.page - b.dateCite.page || a.dateCite.line - b.dateCite.line);
  entries.forEach((e, i) => (e.entryId = `C${String(i + 1).padStart(2, "0")}`));

  // ---- flags: gaps ---------------------------------------------------------------------------
  const gaps: CaseResult["flags"]["gaps"] = [];
  const firstByDate = new Map<string, ChronologyEntry>();
  for (const e of entries) if (!firstByDate.has(e.date)) firstByDate.set(e.date, e);
  const dates = [...firstByDate.keys()].sort();
  for (let i = 1; i < dates.length; i++) {
    const days = dayNo(dates[i]!) - dayNo(dates[i - 1]!);
    if (days >= GAP_DAYS) gaps.push({ from: dates[i - 1]!, to: dates[i]!, days, fromCite: firstByDate.get(dates[i - 1]!)!.dateCite, toCite: firstByDate.get(dates[i]!)!.dateCite });
  }

  // ---- flags: pre-existing -------------------------------------------------------------------
  const injuries = [...new Set(entries.flatMap((e) => e.diagnoses.map((d) => d.description)).filter(Boolean))];
  const history = docs.flatMap((f) => f.history);
  const seen = new Set<string>();
  const preExisting: CaseResult["flags"]["preExisting"] = [];
  for (const h of history) {
    if (seen.has(h.code)) continue;
    seen.add(h.code);
    let related: boolean;
    let how: Via = "rules";
    const byRule = /^[MST]/.test(h.code); // musculoskeletal chapter or a prior injury
    if (model) {
      const r = await isRelated(model, `${h.description} (${h.code})`, injuries);
      related = r ?? byRule;
      how = r === undefined ? "rules" : "llm";
    } else related = byRule;
    if (related && check("pre_existing", h.code, h.cite)) preExisting.push({ code: h.code, description: h.description, cite: h.cite, via: how });
  }

  // ---- flags: contradictions -----------------------------------------------------------------
  const contradictions: CaseResult["flags"]["contradictions"] = [];
  /**
   * Statements of one fact that disagree. Free-text values (mechanism) are compared on letters only
   * and a difference of up to 2 characters counts as the same statement, so OCR noise is not a conflict.
   */
  const conflict = <T extends { value: string; cite: SourceCite }>(kind: "incident_date" | "mechanism" | "laterality", items: T[]) => {
    const key = (v: string) => (kind === "mechanism" ? v.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "") : v);
    const same = (x: string, y: string) => (kind === "mechanism" ? editDistance(key(x), key(y)) <= 2 : x === y);
    const groups: T[][] = [];
    for (const i of items) {
      const g = groups.find((gr) => same(gr[0]!.value, i.value));
      if (g) g.push(i);
      else groups.push([i]);
    }
    if (groups.length < 2) return;
    groups.sort((x, y) => y.length - x.length);
    const a = groups[0]![0]!;
    for (const b of groups.slice(1).map((g) => g[0]!))
      if (check("contradiction", a.value, a.cite) && check("contradiction", b.value, b.cite))
        contradictions.push({ kind, a: { value: a.value, cite: a.cite }, b: { value: b.value, cite: b.cite } });
  };
  conflict("incident_date", docs.flatMap((f) => f.injuryDates));
  conflict("mechanism", docs.flatMap((f) => f.mechanisms));
  const sides = docs.flatMap((f) => f.sides);
  for (const part of new Set(sides.map((s) => s.part))) {
    const ps = sides.filter((s) => s.part === part).map((s) => ({ value: `${s.side} ${part}`, cite: s.cite }));
    conflict("laterality", ps);
  }
  for (const d of docs.flatMap((f) => f.denials)) {
    const re = REGION_TERMS[d.region];
    const h = preExisting.find((p) => re?.test(p.description));
    if (h && check("contradiction", h.code, h.cite) && check("contradiction", d.region, d.cite))
      contradictions.push({ kind: "prior_history", a: { value: h.code, cite: h.cite }, b: { value: `denies prior ${d.region} injury`, cite: d.cite } });
  }

  // ---- specials ------------------------------------------------------------------------------
  let specials = 0;
  const notes: string[] = [];
  for (const b of bills) {
    const sum = b.lines.reduce((s, l) => s + l.amountCents, 0);
    if (b.totalCents === null) {
      specials += sum;
      notes.push(`${b.docId}: total not readable, used sum of ${b.lines.length} lines`);
    } else {
      specials += b.totalCents;
      if (sum !== b.totalCents) notes.push(`${b.docId}: lines add up to ${money(sum)}, statement total ${money(b.totalCents)}`);
    }
  }

  return CaseResult.parse({
    caseId: input.caseId,
    config: opts.config,
    chronology: entries,
    bills,
    flags: { gaps, preExisting, contradictions, specialsTotalCents: specials, specialsNote: notes.length ? notes.join("; ") : null },
    emitted,
    dropped,
    llmCalls: model?.calls ?? 0,
    ...(opts.config === "rules" || opts.config === "rules+llm" ? {} : { readBy }),
  });
}
