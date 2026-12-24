import type { Dataset } from "./generate.js";

/** Plain-text table of what was generated, per split. Every count is computed from the truth files. */
export function summarize(ds: Dataset): string {
  const rows: string[] = [];
  const line = (...c: (string | number)[]) => rows.push(c.map((x, i) => String(x).padStart(i === 0 ? 0 : 13).padEnd(i === 0 ? 26 : 0)).join(""));
  line("", "dev", "holdout", "all");
  const by = (pred: (t: Dataset["cases"][number]["truth"]) => number) => {
    const s = (split?: string) => ds.cases.filter((c) => !split || c.truth.split === split).reduce((a, c) => a + pred(c.truth), 0);
    return [s("dev"), s("holdout"), s()];
  };
  line("cases", ...by(() => 1));
  line("motor vehicle", ...by((t) => +(t.scenario === "motor_vehicle")));
  line("documents", ...by((t) => t.documents.length));
  line("  text / pdf / scan", ...["dev", "holdout", undefined].map((sp) => {
    const docs = ds.cases.filter((c) => !sp || c.truth.split === sp).flatMap((c) => c.truth.documents);
    return ["text", "pdf", "scan"].map((f) => docs.filter((d) => d.format === f).length).join("/");
  }));
  line("pages", ...by((t) => t.documents.reduce((a, d) => a + d.pages, 0)));
  line("encounters", ...by((t) => t.encounters.length));
  line("diagnosis mentions", ...by((t) => t.encounters.reduce((a, e) => a + e.diagnoses.length, 0)));
  line("procedure mentions", ...by((t) => t.encounters.reduce((a, e) => a + e.procedures.length, 0)));
  line("bill lines", ...by((t) => t.bills.reduce((a, b) => a + b.lines.length, 0)));
  line("cases with gap >= 30d", ...by((t) => +(t.treatmentGaps.length > 0)));
  line("cases with pre-existing", ...by((t) => +(t.preExisting.length > 0)));
  line("cases with contradiction", ...by((t) => +(t.contradictions.length > 0)));
  line("contradictions", ...by((t) => t.contradictions.length));
  const docs = ds.cases.map((c) => c.truth.documents.length);
  rows.push(`documents per case: min ${Math.min(...docs)}, max ${Math.max(...docs)}`);
  return rows.join("\n");
}
