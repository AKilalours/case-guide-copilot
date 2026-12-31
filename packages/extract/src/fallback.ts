/**
 * Option 2: local-model fallback for documents that neither the built-in rules nor a source profile can
 * read. The model sees the document's lines, each tagged with its page and line number, and returns the
 * fields with the tag of the line each came from. Citations are built from our own copy of that line,
 * never from model text, and the pipeline's exact-match check drops any value the line does not contain.
 */
import { z } from "zod";
import type { DocType, SourceCite } from "@cgc/schema";
import type { IngestedDoc, Line } from "./ingest.js";
import type { LocalModel } from "./llm.js";
import { validIcd, type DocFacts, type Visit } from "./rules.js";
import { findDates } from "./values.js";

const lineRef = z.union([z.string(), z.number()]).nullable().optional();
const str = z.union([z.string(), z.number()]).nullable().optional().transform((v) => (v === null || v === undefined ? undefined : String(v)));
const arr = <T extends z.ZodTypeAny>(t: T) => z.array(t).nullable().optional().transform((v) => v ?? []);
const Answer = z.object({
  doc_type: z.string().nullable().optional(),
  visits: arr(
    z.object({
      date: str,
      date_line: lineRef,
      provider: str,
      provider_line: lineRef,
      diagnoses: arr(z.object({ code: str, line: lineRef })),
      procedures: arr(z.object({ code: str, units: z.number().nullable().optional(), line: lineRef })),
    }),
  ),
  bill_lines: arr(z.object({ date: str, code: str, units: z.number().nullable().optional(), amount: str, line: lineRef })),
  total: z.object({ amount: str, line: lineRef }).nullable().optional(),
  injury_dates: arr(z.object({ date: str, line: lineRef })),
  mechanisms: arr(z.object({ text: str, line: lineRef })),
  sides: arr(z.object({ side: str, part: str, line: lineRef })),
  history: arr(z.object({ code: str, description: str, line: lineRef })),
  denials: arr(z.object({ region: str, line: lineRef })),
});
export type FallbackAnswer = z.infer<typeof Answer>;

const TYPES: DocType[] = ["er_visit", "imaging_report", "specialist_note", "pt_note", "pharmacy_record", "itemized_bill"];
const REGIONS = ["neck", "low back", "knee", "shoulder", "wrist", "ankle"];

export function fallbackPrompt(doc: IngestedDoc): string {
  const body = doc.lines
    .filter((l) => l.text.trim())
    .map((l) => `[p${l.page}:${l.line}] ${l.text.replace(/\s+/g, " ").trim()}`)
    .join("\n");
  return `You read one medical-record document from a personal-injury case. Each line starts with its tag [p<page>:<line>].

${body}

Return JSON with these keys. Every value must be copied exactly from one line (do not convert dates or amounts), and "line" (or "date_line", "provider_line") must be the tag of that line, like "p1:7". Leave out anything you cannot find; never guess.
- "doc_type": one of ${TYPES.join(", ")}, or "other".
- "visits": for clinical documents, one per visit or session: {"date": "the visit date exactly as printed", "date_line", "provider": "name as printed", "provider_line", "diagnoses": [{"code": "ICD-10-CM code as printed, e.g. S13.4XXA", "line"}], "procedures": [{"code": "5-digit CPT", "units": number, "line"}]}. Attach each code to the visit it belongs to. List every code under every visit, even when the same codes repeat at each session.
- "bill_lines": for bills or pharmacy records, one per charge row: {"date": "as printed", "code": "5-digit CPT, or RX for a medication", "units": number, "amount": "1450.00", "line"}.
- "total": the statement total, {"amount": "1450.00", "line"}, or null.
- "injury_dates": [{"date": "as printed", "line"}] for the stated date of injury or accident.
- "mechanisms": [{"text": "how the injury happened, copied exactly", "line"}].
- "sides": [{"side": "right or left", "part": "knee, shoulder, wrist or ankle", "line"}] for a stated injured side.
- "history": past medical history conditions with a code: [{"code", "description", "line"}].
- "denials": [{"region": one of ${REGIONS.join(", ")}, "line"}] where the patient denies prior injury to that region.
Answer with JSON only.`;
}

/** Parse a tag such as "p2:14", "p2 l14" or 14 (page 1). */
function lineOf(doc: IngestedDoc, ref: string | number | null | undefined): Line | undefined {
  if (ref === null || ref === undefined) return undefined;
  const m = /p?\s*(\d+)\s*[:\sl,-]+\s*l?\s*(\d+)/i.exec(String(ref));
  const [page, line] = m ? [Number(m[1]), Number(m[2])] : [1, Number(ref)];
  return doc.lines.find((l) => l.page === page && l.line === line && l.text.trim());
}

const isoOk = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
/**
 * The model is asked to copy dates as printed; the generic reader turns them into dates (day first for
 * 06.07.2024, month first for 06/07/2024), so the model never decides the order. The cited line must still contain the date.
 */
const toIso = (s: string | undefined) => (s ? findDates(s)[0]?.iso ?? (isoOk(s) ? s : undefined) : undefined);
/** The model copies codes as printed ("ICD10 S63.501A", "CPT 99214"): take the code-shaped token. */
const icdIn = (s: string | undefined) => [...(s ?? "").toUpperCase().matchAll(/\b([A-TV-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\b/g)].map((m) => m[1]!).find(validIcd);
const cptIn = (s: string | undefined) => /(?<![\d.])(\d{5})(?![\d.])/.exec(s ?? "")?.[1];
const toCents = (s: string | undefined) => {
  const m = s && /([\d,]+)\.(\d{2})/.exec(s);
  return m ? Number(m[1]!.replace(/,/g, "")) * 100 + Number(m[2]) : undefined;
};

/** Turn the model's answer into the same facts shape the rules produce. Values without a real line are dropped here. */
export function factsFromAnswer(doc: IngestedDoc, a: FallbackAnswer): DocFacts {
  const cite = (l: Line): SourceCite => ({ docId: doc.docId, page: l.page, line: l.line, quote: l.text.replace(/\s+/g, " ").trim() });
  const type = TYPES.includes(a.doc_type as DocType) ? (a.doc_type as DocType) : "unknown";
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
  if (type === "itemized_bill" || type === "pharmacy_record") {
    const bill: NonNullable<DocFacts["bill"]> = { kind: type, lines: [] };
    for (const b of a.bill_lines) {
      const l = lineOf(doc, b.line);
      const cents = toCents(b.amount);
      const code = type === "pharmacy_record" ? "RX" : cptIn(b.code);
      const bd = toIso(b.date);
      if (l && bd && cents !== undefined && code && (code === "RX" || /^\d{5}$/.test(code)))
        bill.lines.push({ date: bd, code, units: b.units ?? 1, amountCents: cents, cite: cite(l) });
    }
    const tl = lineOf(doc, a.total?.line);
    const tc = toCents(a.total?.amount);
    if (tl && tc !== undefined) bill.total = { cents: tc, cite: cite(tl) };
    facts.bill = bill;
  } else if (type !== "unknown") {
    for (const v of a.visits) {
      const dl = lineOf(doc, v.date_line), pl = lineOf(doc, v.provider_line);
      const provider = v.provider?.replace(/[^A-Za-z ,.'-]/g, "").replace(/\s+/g, " ").replace(/[ ,.]+$/, "").trim();
      const vd = toIso(v.date);
      if (!dl || !pl || !vd || !provider) continue;
      const visit: Visit = { date: vd, dateCite: cite(dl), provider, providerCite: cite(pl), diagnoses: [], procedures: [] };
      for (const d of v.diagnoses) {
        const l = lineOf(doc, d.line), code = icdIn(d.code);
        if (l && code) visit.diagnoses.push({ code, description: "", cite: cite(l) });
      }
      for (const p of v.procedures) {
        const l = lineOf(doc, p.line), code = cptIn(p.code);
        if (l && code) visit.procedures.push({ code, units: p.units ?? 1, description: "", cite: cite(l) });
      }
      facts.visits.push(visit);
    }
  }
  for (const d of a.injury_dates) {
    const l = lineOf(doc, d.line);
    const id = toIso(d.date);
    if (l && id) facts.injuryDates.push({ value: id, cite: cite(l) });
  }
  for (const m of a.mechanisms) {
    const l = lineOf(doc, m.line);
    if (l && m.text) facts.mechanisms.push({ value: m.text.replace(/\.$/, "").toLowerCase(), cite: cite(l) });
  }
  for (const s of a.sides) {
    const l = lineOf(doc, s.line), side = s.side?.toLowerCase(), part = s.part?.toLowerCase();
    if (l && (side === "right" || side === "left") && part && ["knee", "shoulder", "wrist", "ankle"].includes(part)) facts.sides.push({ side, part, cite: cite(l) });
  }
  for (const h of a.history) {
    const l = lineOf(doc, h.line), code = icdIn(h.code);
    if (l && code) facts.history.push({ code, description: h.description ?? "", cite: cite(l) });
  }
  for (const d of a.denials) {
    const l = lineOf(doc, d.line), region = d.region?.toLowerCase();
    if (l && region && REGIONS.includes(region)) facts.denials.push({ region, cite: cite(l) });
  }
  return facts;
}

export async function readWithModel(model: LocalModel, doc: IngestedDoc): Promise<DocFacts | undefined> {
  const a = await model.json(fallbackPrompt(doc), Answer, { num_ctx: 8192, num_predict: 3072 });
  return a ? factsFromAnswer(doc, a) : undefined;
}
