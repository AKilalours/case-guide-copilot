import { z } from "zod";

/** ISO calendar date, YYYY-MM-DD. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * A pointer to one line of one document.
 * page and line are 1-based. Line numbers count lines on that page,
 * exactly as the document is paginated in every rendered format.
 */
export const Citation = z.object({
  docId: z.string(),
  page: z.number().int().min(1),
  line: z.number().int().min(1),
});
export type Citation = z.infer<typeof Citation>;

export const DocType = z.enum([
  "er_visit",
  "imaging_report",
  "specialist_note",
  "pt_note",
  "pharmacy_record",
  "itemized_bill",
]);
export type DocType = z.infer<typeof DocType>;

/** How the document is delivered to the pipeline. */
export const DocFormat = z.enum(["text", "pdf", "scan"]);
export type DocFormat = z.infer<typeof DocFormat>;

export const DocumentMeta = z.object({
  docId: z.string(),
  type: DocType,
  format: DocFormat,
  provider: z.string(),
  facility: z.string(),
  /** Date printed on the document (service date or statement date). */
  date: IsoDate,
  pages: z.number().int().min(1),
  /** Files the pipeline is allowed to read, relative to the case folder. */
  files: z.array(z.string()).min(1),
});
export type DocumentMeta = z.infer<typeof DocumentMeta>;

export const Diagnosis = z.object({ code: z.string(), description: z.string(), cite: Citation });
export const Procedure = z.object({
  cpt: z.string(),
  description: z.string(),
  units: z.number().int().min(1),
  cite: Citation,
});

/** One clinical visit. Pharmacy fills are not encounters. */
export const Encounter = z.object({
  encounterId: z.string(),
  date: IsoDate,
  provider: z.string(),
  facility: z.string(),
  docId: z.string(),
  dateCite: Citation,
  providerCite: Citation,
  diagnoses: z.array(Diagnosis),
  procedures: z.array(Procedure),
});
export type Encounter = z.infer<typeof Encounter>;

export const BillLine = z.object({
  date: IsoDate,
  code: z.string(),
  description: z.string(),
  amountCents: z.number().int().min(0),
  cite: Citation,
});
export const Bill = z.object({
  docId: z.string(),
  facility: z.string(),
  lines: z.array(BillLine).min(1),
  totalCents: z.number().int().min(0),
  totalCite: Citation,
});
export type Bill = z.infer<typeof Bill>;

export const TreatmentGap = z.object({ from: IsoDate, to: IsoDate, days: z.number().int().min(30) });
export type TreatmentGap = z.infer<typeof TreatmentGap>;

export const PreExisting = z.object({
  code: z.string(),
  description: z.string(),
  diagnosedYear: z.number().int(),
  cite: Citation,
});

export const ContradictionKind = z.enum(["incident_date", "laterality", "mechanism", "prior_history"]);
export const Contradiction = z.object({
  kind: ContradictionKind,
  a: z.object({ value: z.string(), cite: Citation }),
  b: z.object({ value: z.string(), cite: Citation }),
});
export type Contradiction = z.infer<typeof Contradiction>;

export const Scenario = z.enum(["motor_vehicle", "slip_and_fall"]);
export const Split = z.enum(["dev", "holdout"]);

export const CaseTruth = z.object({
  caseId: z.string(),
  split: Split,
  scenario: Scenario,
  incidentDate: IsoDate,
  client: z.object({ name: z.string(), dob: IsoDate }),
  documents: z.array(DocumentMeta).min(5).max(15),
  encounters: z.array(Encounter).min(1),
  bills: z.array(Bill).min(1),
  specialsTotalCents: z.number().int(),
  treatmentGaps: z.array(TreatmentGap),
  preExisting: z.array(PreExisting),
  contradictions: z.array(Contradiction),
});
export type CaseTruth = z.infer<typeof CaseTruth>;

export const Splits = z.object({
  seed: z.number().int(),
  dev: z.array(z.string()).length(40),
  holdout: z.array(z.string()).length(20),
});
export type Splits = z.infer<typeof Splits>;

/** Fixed layout shared by the generator, renderers and the citation checker. */
export const PAGE_LINES = 40;
export const GAP_DAYS = 30;
