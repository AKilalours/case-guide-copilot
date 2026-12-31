import { ITEM_METRICS, type CaseScore, type Counts, type Metric } from "./score.js";
import { bootstrap, median, wilson } from "./stats.js";

export interface Estimate {
  value: number;
  ci: [number, number];
  n: number;
  method: "bootstrap-cases" | "wilson";
}
export interface Report {
  cases: number;
  metrics: Record<string, Estimate>;
  byFormat: Record<string, Record<string, { precision: number; recall: number; tp: number; fp: number; fn: number }>>;
  citationByFormat: Record<string, { validity: number; valid: number; total: number }>;
  specials: { medianErrorCents: number; meanErrorCents: number; maxErrorCents: number; exact: number; exactShare: Estimate };
  targets: Record<string, { target: string; met: boolean }>;
}

const sum = (xs: CaseScore[], f: (s: CaseScore) => Counts): Counts =>
  xs.reduce((a, s) => ({ tp: a.tp + f(s).tp, fp: a.fp + f(s).fp, fn: a.fn + f(s).fn }), { tp: 0, fp: 0, fn: 0 });
const P = (c: Counts) => c.tp / (c.tp + c.fp);
const R = (c: Counts) => c.tp / (c.tp + c.fn);

export function aggregate(scores: CaseScore[]): Report {
  const metrics: Record<string, Estimate> = {};
  for (const m of ITEM_METRICS) {
    const c = sum(scores, (s) => s.counts[m]);
    metrics[`${m}.precision`] = { value: P(c), ci: bootstrap(scores, (xs) => P(sum(xs, (s) => s.counts[m]))), n: c.tp + c.fp, method: "bootstrap-cases" };
    metrics[`${m}.recall`] = { value: R(c), ci: bootstrap(scores, (xs) => R(sum(xs, (s) => s.counts[m]))), n: c.tp + c.fn, method: "bootstrap-cases" };
  }
  for (const m of ["gap", "pre_existing", "contradiction"] as Metric[]) {
    const c = sum(scores, (s) => s.counts[m]);
    metrics[`${m}.recall`] = { value: R(c), ci: wilson(c.tp, c.tp + c.fn), n: c.tp + c.fn, method: "wilson" };
    metrics[`${m}.precision`] = { value: P(c), ci: wilson(c.tp, c.tp + c.fp), n: c.tp + c.fp, method: "wilson" };
  }
  const prov = (xs: CaseScore[]) => xs.reduce((a, s) => a + s.provider.correct, 0) / xs.reduce((a, s) => a + s.provider.total, 0);
  metrics["provider.accuracy"] = { value: prov(scores), ci: bootstrap(scores, prov), n: scores.reduce((a, s) => a + s.provider.total, 0), method: "bootstrap-cases" };
  const cit = (xs: CaseScore[]) => xs.reduce((a, s) => a + s.citations.valid, 0) / xs.reduce((a, s) => a + s.citations.total, 0);
  metrics["citation.validity"] = { value: cit(scores), ci: bootstrap(scores, cit), n: scores.reduce((a, s) => a + s.citations.total, 0), method: "bootstrap-cases" };
  const asg = (xs: CaseScore[]) => xs.reduce((a, s) => a + s.assignment.correct, 0) / xs.reduce((a, s) => a + s.assignment.total, 0);
  metrics["assignment.accuracy"] = { value: asg(scores), ci: bootstrap(scores, asg), n: scores.reduce((a, s) => a + s.assignment.total, 0), method: "bootstrap-cases" };
  const drop = (xs: CaseScore[]) => xs.reduce((a, s) => a + s.entries.dropped, 0) / xs.reduce((a, s) => a + s.entries.dropped + s.entries.kept, 0);
  metrics["entries.dropped_share"] = { value: drop(scores), ci: bootstrap(scores, drop), n: scores.reduce((a, s) => a + s.entries.dropped + s.entries.kept, 0), method: "bootstrap-cases" };

  const byFormat: Report["byFormat"] = {};
  const citationByFormat: Report["citationByFormat"] = {};
  for (const f of ["text", "pdf", "scan"] as const) {
    byFormat[f] = {};
    for (const m of ITEM_METRICS) {
      const c = sum(scores, (s) => s.byFormat[f][m]);
      byFormat[f][m] = { precision: P(c), recall: R(c), ...c };
    }
    const v = scores.reduce((a, s) => a + s.citationsByFormat[f].valid, 0), t = scores.reduce((a, s) => a + s.citationsByFormat[f].total, 0);
    citationByFormat[f] = { validity: v / t, valid: v, total: t };
  }

  const errs = scores.map((s) => s.specialsErrorCents);
  const exact = errs.filter((e) => e === 0).length;
  const specials = {
    medianErrorCents: median(errs),
    meanErrorCents: errs.reduce((a, b) => a + b, 0) / errs.length,
    maxErrorCents: Math.max(...errs),
    exact,
    exactShare: { value: exact / errs.length, ci: wilson(exact, errs.length), n: errs.length, method: "wilson" as const },
  };

  // Targets exactly as pre-registered in docs/eval-plan.md.
  const g = (k: string) => metrics[k]!.value;
  const targets: Report["targets"] = {
    "encounter.recall": { target: ">= 0.90", met: g("encounter.recall") >= 0.9 },
    "encounter.precision": { target: ">= 0.95", met: g("encounter.precision") >= 0.95 },
    "provider.accuracy": { target: ">= 0.90", met: g("provider.accuracy") >= 0.9 },
    "diagnosis.recall": { target: ">= 0.90", met: g("diagnosis.recall") >= 0.9 },
    "diagnosis.precision": { target: ">= 0.95", met: g("diagnosis.precision") >= 0.95 },
    "procedure.recall": { target: ">= 0.90", met: g("procedure.recall") >= 0.9 },
    "procedure.precision": { target: ">= 0.95", met: g("procedure.precision") >= 0.95 },
    "bill_line.recall": { target: ">= 0.90", met: g("bill_line.recall") >= 0.9 },
    "bill_line.precision": { target: ">= 0.95", met: g("bill_line.precision") >= 0.95 },
    "citation.validity": { target: ">= 0.98", met: g("citation.validity") >= 0.98 },
    "gap.recall": { target: ">= 0.90", met: g("gap.recall") >= 0.9 },
    "pre_existing.recall": { target: ">= 0.85", met: g("pre_existing.recall") >= 0.85 },
    "specials.median_error": { target: "$0.00", met: specials.medianErrorCents === 0 },
  };
  return { cases: scores.length, metrics, byFormat, citationByFormat, specials, targets };
}

const pct = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");

export function toMarkdown(title: string, reports: Record<string, Report>): string {
  const cfgs = Object.keys(reports);
  const first = reports[cfgs[0]!]!;
  const out = [`### ${title}`, "", `Cases: ${first.cases}. 95% intervals: case-level bootstrap (2,000 resamples, seed 1) or Wilson, as marked.`, ""];
  out.push(`| Metric | Target | ${cfgs.map((c) => `${c} (95% CI)`).join(" | ")} | n |`, `|---|---|${cfgs.map(() => "---|").join("")}---|`);
  for (const k of Object.keys(first.metrics)) {
    const t = first.targets[k]?.target ?? "";
    const cells = cfgs.map((c) => {
      const e = reports[c]!.metrics[k]!;
      const mark = reports[c]!.targets[k] ? (reports[c]!.targets[k]!.met ? " ✓" : " ✗") : "";
      return `${pct(e.value)} (${pct(e.ci[0])}-${pct(e.ci[1])})${e.method === "wilson" ? " W" : ""}${mark}`;
    });
    out.push(`| ${k} | ${t} | ${cells.join(" | ")} | ${first.metrics[k]!.n} |`);
  }
  const sp = (c: string) => reports[c]!.specials;
  out.push(
    `| specials: median abs error | $0.00 | ${cfgs.map((c) => `$${(sp(c).medianErrorCents / 100).toFixed(2)}${reports[c]!.targets["specials.median_error"]!.met ? " ✓" : " ✗"}`).join(" | ")} | ${first.cases} |`,
    `| specials: mean / max abs error | | ${cfgs.map((c) => `$${(sp(c).meanErrorCents / 100).toFixed(2)} / $${(sp(c).maxErrorCents / 100).toFixed(2)}`).join(" | ")} | ${first.cases} |`,
    `| specials: cases exact to the cent | | ${cfgs.map((c) => `${sp(c).exact}/${first.cases} (${pct(sp(c).exactShare.ci[0])}-${pct(sp(c).exactShare.ci[1])}) W`).join(" | ")} | ${first.cases} |`,
  );
  out.push("", "By delivery format (recall / precision; citation validity):", "", `| Format | Config | encounter | diagnosis | procedure | bill_line | citations |`, `|---|---|---|---|---|---|---|`);
  for (const f of ["text", "pdf", "scan"])
    for (const c of cfgs) {
      const b = reports[c]!.byFormat[f]!;
      const cv = reports[c]!.citationByFormat[f]!;
      out.push(`| ${f} | ${c} | ${["encounter", "diagnosis", "procedure", "bill_line"].map((m) => `${pct(b[m]!.recall)} / ${pct(b[m]!.precision)}`).join(" | ")} | ${pct(cv.validity)} (${cv.valid}/${cv.total}) |`);
    }
  return out.join("\n");
}
