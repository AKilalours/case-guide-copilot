import { CaseTruth, Splits, StressSplit } from "@cgc/schema";
import { buildCase, type CaseFlags, type GeneratedCase } from "./case.js";
import { Rng } from "./rng.js";

export const DEFAULT_SEED = 20261224;
export const N_CASES = 60;
export const N_HOLDOUT = 20;

/** Share of cases per split that carry each planted property. Quotas, not coin flips, so both splits get positives. */
export const QUOTAS = { motorVehicle: 0.6, gap: 0.45, preExisting: 0.4, contradiction: 0.35 } as const;

function assign(rng: Rng, n: number, share: number): boolean[] {
  const k = Math.round(n * share);
  return rng.shuffle(Array.from({ length: n }, (_, i) => i < k));
}

export interface Dataset {
  seed: number;
  cases: GeneratedCase[];
  splits: Splits;
}

export function generateAll(seed = DEFAULT_SEED): Dataset {
  const root = new Rng(seed);
  const ids = Array.from({ length: N_CASES }, (_, i) => `PI-${String(i + 1).padStart(3, "0")}`);
  const order = root.fork("split").shuffle(ids);
  const holdout = order.slice(0, N_HOLDOUT).sort();
  const dev = order.slice(N_HOLDOUT).sort();

  const flags = new Map<string, CaseFlags>();
  for (const [name, group] of [["dev", dev], ["holdout", holdout]] as const) {
    const q = root.fork(`quota-${name}`);
    const mv = assign(q, group.length, QUOTAS.motorVehicle);
    const gap = assign(q, group.length, QUOTAS.gap);
    const pre = assign(q, group.length, QUOTAS.preExisting);
    const con = assign(q, group.length, QUOTAS.contradiction);
    group.forEach((id, i) =>
      flags.set(id, { scenario: mv[i] ? "motor_vehicle" : "slip_and_fall", gap: gap[i]!, preExisting: pre[i]!, contradiction: con[i]! }),
    );
  }

  const cases = ids.map((id) => {
    const split = holdout.includes(id) ? "holdout" : "dev";
    const c = buildCase(id, split, flags.get(id)!, root.fork(`case-${id}`));
    CaseTruth.parse(c.truth);
    return c;
  });
  return { seed, cases, splits: Splits.parse({ seed, dev, holdout }) };
}

export const STRESS_SEED = 7_000_777;

export interface StressDataset {
  seed: number;
  cases: GeneratedCase[];
  splits: StressSplit;
}

/**
 * Stress set: 10 cases in two document layouts the rules were never written for (5 in "q", 5 in "r"),
 * mostly delivered as noisy fax scans. Never used for building; scored once.
 */
export function generateStress(seed = STRESS_SEED): StressDataset {
  const root = new Rng(seed);
  const ids = Array.from({ length: 10 }, (_, i) => `ST-${String(i + 1).padStart(3, "0")}`);
  const q = root.fork("quota-stress");
  const mv = assign(q, 10, QUOTAS.motorVehicle);
  const gap = assign(q, 10, 0.5);
  const pre = assign(q, 10, 0.4);
  const con = assign(q, 10, 0.4);
  const cases = ids.map((id, i) => {
    const flags: CaseFlags = { scenario: mv[i] ? "motor_vehicle" : "slip_and_fall", gap: gap[i]!, preExisting: pre[i]!, contradiction: con[i]! };
    const c = buildCase(id, "stress", flags, root.fork(`case-${id}`), { layout: i < 5 ? "q" : "r", formatCuts: [0.15, 0.4] });
    CaseTruth.parse(c.truth);
    return c;
  });
  return { seed, cases, splits: StressSplit.parse({ seed, stress: ids }) };
}
