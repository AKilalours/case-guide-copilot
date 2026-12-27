# Evaluation plan (pre-registered)

Written and committed in PR A, before any extraction code exists.
Any change to a metric, matching rule or target after held-out results are seen must be listed under
"Changes after results" at the bottom of this file and in the README, with the date and the reason.

## Data

- 60 sample cases from `pnpm gen` (seed 20261224). All people, facilities and events are invented.
- Split fixed by the generator: 40 dev cases, 20 held-out cases (`data/generated/splits.json`).
- `data/manifest.json` holds a hash of every case. The test suite fails if regenerated data no longer
  matches it, so the held-out set cannot change without a visible diff.
- Held-out truth files are never opened while building or tuning. Only the eval script reads them.

Known limit, stated now: every case comes from the same generator templates. Held-out cases test new
case *content* (people, dates, codes, gaps, contradictions, delivery format), not new document *layouts*.
Scores on this set are an upper bound on what the pipeline would do on real records.

## What is scored (PR B)

Unit of scoring is the 20 held-out cases. Each metric is reported overall and by delivery format
(text, digital PDF, scan).

| Metric | Definition | Match rule | Target |
|---|---|---|---|
| Encounter recall / precision | Chronology entries vs truth encounters | Same date and same source document | R ≥ 0.90, P ≥ 0.95 |
| Provider | Provider name per matched encounter | Lowercase, punctuation and credentials (MD, DO, PT, DPT) removed, exact | ≥ 0.90 accuracy |
| Diagnosis codes | ICD-10 codes per matched encounter | Exact code after uppercasing and trimming | R ≥ 0.90, P ≥ 0.95 |
| Procedure codes | CPT codes per matched encounter | Exact 5-character code | R ≥ 0.90, P ≥ 0.95 |
| Bill lines | (date, code, amount) per bill document | All three equal, amount to the cent | R ≥ 0.90, P ≥ 0.95 |
| Citation validity | Share of emitted citations that resolve | Page and line exist in the canonical text and that line contains the cited value | ≥ 0.98 |
| Dropped entries | Share of entries removed for an invalid citation | Reported, no target | n/a |
| Gap detection | Planted 30+ day gaps found | Same start and end date | R ≥ 0.90; precision reported |
| Pre-existing flag | Planted pre-existing conditions found | Same ICD-10 code in the same case | R ≥ 0.85; precision reported (the I10 hypertension line is a planted distractor and counts as a false positive) |
| Contradictions | Planted contradictions found | Same kind and both cited documents equal | Recall reported, no target |
| Specials total | Total medical specials per case | Absolute error in dollars | Median error $0.00; share of cases exact to the cent reported |

Precision and recall are micro-averaged over all items in the 20 cases.

## Confidence intervals

- Item-level metrics (codes, bill lines, citations, encounters): 95% percentile bootstrap, resampling
  **cases** (not items) with replacement, 2,000 resamples, fixed seed 1. Resampling cases respects the
  fact that items from one case are not independent.
- Case- or event-level rates with small counts (gap recall, pre-existing recall, contradiction recall):
  95% Wilson score interval. The held-out set has 9 planted gaps, 8 pre-existing conditions and
  10 contradictions, so these intervals will be wide and the README will say so.

## Configurations

Two configurations are scored, each once: rules only, and rules plus the local model (Ollama) on the
hard fields. Both are reported, including where the model makes things worse.

## Protocol

1. Build and tune on dev cases only.
2. Freeze code. Record the commit hash.
3. Run the held-out eval once. The script writes `results/holdout.json` with the commit hash and
   refuses to overwrite it.
4. A rerun is allowed only for a bug in the eval script itself. It requires a written reason, which is
   appended to `results/holdout-runs.log` and quoted in the README together with both sets of numbers.

## Changes after results

None. Held-out run completed once on 2026-12-27 at commit cff66c6. Gap recall (0.889) missed its
0.90 target; it is reported as missed, and no metric, rule or target was changed.

## Stress set (added in PR B2, after the held-out run)

Added on request after the held-out results were known, so it is not part of the pre-registration. It uses
the same metrics, match rules and score-once protocol (`results/stress.json`, refuses to overwrite). The
extraction pipeline was not changed. The scorer was extended to accept the stress layouts' printed date
and money forms; a test shows those forms never occur in dev or held-out documents, and rescoring dev gave
identical numbers. Result: every extraction metric fell to 0 (see README).
