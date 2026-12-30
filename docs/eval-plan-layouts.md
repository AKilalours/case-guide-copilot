# Evaluation plan: unseen document layouts (pre-registered)

Written and committed before any build work for unseen layouts, and before the evaluation set exists.
Any change to a metric, rule or target after results are seen must be listed under "Changes after
results" at the bottom of this file and in the README, with the date and the reason.

## Decision being tested

The combination chosen on 2026-12-27:

1. **Rules first**: the existing built-in rules (PR B) for the layouts they know.
2. **Option 1, per-source onboarding**: a source profile (config only) per known document source, with
   title patterns, label synonyms, date and money formats and line patterns.
3. **Option 2, local-model fallback**: for any document the rules and profiles do not cover, a local model
   (Ollama) reads the page, and the same exact-match citation check drops every value whose cited line
   does not contain it.

## Configurations (each scored once)

| Name | Built-in rules | Source profiles | Model line repair (from PR B) | Model fallback |
|---|---|---|---|---|
| `option1` (Option 1 only) | yes | yes | no | no |
| `option2` (Option 2 only) | yes | no | yes | yes |
| `combined` (the decision) | yes | yes | yes | yes |

*Definition added here, not in the proposal:* "Option 1 only" uses no model at all, and "Option 2 only"
keeps PR B's existing model line repair, because Option 2 was described as "rules first, then the model".

## Evaluation set (does not exist yet)

- A **procedural layout generator** is committed before the seed is known. It draws each layout family's
  titles, field labels, section names, date format, money format, code placement and bill column order
  from fixed option lists, independently per family.
- **The code is frozen first.** Only then does the project owner give the seed. Nobody building the
  system can tune to the layouts.
- From the seed: **4 layout families × 6 cases = 24 cases**, case content from the same case planner as
  dev and held-out (visits, codes, gaps, pre-existing conditions, contradictions; quotas: 60% motor
  vehicle, 50% gap, 40% pre-existing, 40% contradiction, per family where possible).
- In each family, **case 1 is the onboarding sample**, delivered as text and digital PDF. Only Option 1
  onboarding may look at it (its documents and its ground truth, as a real onboarding would check a
  sample against a manual review). It is never scored.
- Cases 2-6 of each family are the **20 scored cases**. 10 are delivered entirely as text and digital
  PDF (**text/PDF half**) and 10 entirely as fax scans with the stress-set fax noise (**fax half**):
  families A and B have 3 fax cases, C and D have 2.
- The current stress set (layouts q and r) has been seen and is **not** used for this evaluation. It may
  be used for development, as may layouts from seeds other than the evaluation seed.

## Onboarding protocol (Option 1)

- Onboarding is **AI-assisted**: source profiles are written with an AI coding tool, not by hand. The
  README must say so.
- For each family, wall-clock time is recorded by script: `pnpm onboard:start <family>` before opening
  the onboarding sample, `pnpm onboard:stop <family>` when the profile is done. Times go to
  `results/onboarding-times.json`.
- Onboarding may add or edit files under `profiles/` only. A check compares the scoring commit with the
  frozen commit and fails if anything outside `profiles/` and `results/` changed.
- Scored cases are not opened during onboarding.

## Metrics

Same definitions, match rules and intervals as [eval-plan.md](eval-plan.md) (case-level bootstrap,
2,000 resamples, seed 1; Wilson for counts), plus one new metric:

- **Code-to-visit assignment** *(definition added here; the proposal called it "visit date assigned to
  the right visit")*: of the extracted diagnosis and procedure codes that are true codes of some visit in
  the same document, the share attached to the visit with the right date. This measures the main risk of
  the model fallback: right value, wrong field.

Every metric is reported for the **text/PDF half** and the **fax half** separately, for each of the three
configurations.

## Targets

As proposed and accepted, unchanged:

| | Option 1 (after onboarding) | Option 2 (zero-shot) |
|---|---|---|
| Visits, ICD-10, CPT, bill-line recall (text/PDF) | ≥ 0.90 | ≥ 0.60 |
| Precision, same fields (text/PDF) | ≥ 0.95 | ≥ 0.95 |
| Citation validity | ≥ 0.98 | ≥ 0.98 |
| Visit date assigned to the right visit | ≥ 0.95 | ≥ 0.95 |
| Onboarding time per source | ≤ 2 h, measured by script | n/a |
| Fax half | reported, no target (OCR-bound) | reported, no target |
| Dev regression | no metric drops by more than 0.01 | same |

**Combined:** precision and citation-validity targets are the stricter of the two options: precision
≥ 0.95 and citation validity ≥ 0.98 (both options have the same values). Code-to-visit assignment
≥ 0.95. *Not set in the proposal and therefore not added here:* a recall target for the combined
configuration. Its recall is reported next to both options' recall targets, with no pass or fail.

Targets apply to the text/PDF half. Citation validity and code-to-visit assignment are also reported on
the fax half, without a target.

## Dev regression check

Run on the 40 dev cases (original layouts) with the frozen code, before the seed is given:
`option1` against PR B `rules`, `option2` and `combined` against PR B `rules+llm`, using the committed
`results/dev.json`. Passes if no metric in the pre-registered list drops by more than 0.01. The original
held-out set is not scored again.

## Protocol

1. Commit this plan. 2. Commit the procedural layout generator. 3. Build, run the dev regression check,
freeze: commit and push, record the commit hash. 4. The project owner gives the seed. 5. Generate the set
and commit its manifest. 6. Onboard the 4 families (timed, `profiles/` only). 7. Score each configuration
once on the 20 scored cases (`results/layouts.json`, which the tool refuses to overwrite). 8. Report every
metric, by half, including misses.

## Known limits, stated now

- The layout option lists are written by the same person who builds the system, so the new layouts come
  from a space the builder knows, even though the specific combination is unknown until the seed. Real
  sources would vary in ways the lists do not cover.
- Fax image cleanup is not part of this work.

## Clarifications before the freeze

Added while building, before the seed was given and before any evaluation data existed. No metric or
target changed.

1. **Reading order.** For each document: the built-in rules read it; a source profile whose titles match
   replaces that reading only if it reads strictly more facts (visits, codes, bill lines, totals, history
   entries); the model fallback runs only if neither read anything. Titles are shared between sources, so
   among matching profiles the one that reads the most wins. This keeps "rules first", and avoids the built-in
   rules half-reading a new source and blocking its profile. Found while practising on test seed 29, where
   several families share titles.
2. **Files allowed after the freeze**: `profiles/`, `results/` and `data/layouts-manifest.json` (written by
   step 5, generating the set). The freeze commit is marked with the git tag `layouts-freeze`; `pnpm
   eval:layouts` refuses to run if anything else changed since that tag.
3. **Onboarding tools.** `pnpm onboard:show <family>` prints the onboarding sample's documents and refuses any
   other case. Ground truth of the onboarding sample may be used to check a profile, as stated above.
4. **Model fallback output** is marked `via: llm`, like PR B's line repairs. Dates the model copies as
   printed are read by value; the cited line must still contain the date.
5. **Practice.** The engine was developed against layouts from test seeds (1, 2, 3, 11, 29, 101, 4242,
   90001), never the evaluation seed. Practice profiles are not committed under `profiles/`; one is a test
   fixture.

## Run record: first scored run interrupted, then rerun

1. **First run, interrupted.** Started 2026-12-30 01:29:11 EST at commit `58f448b` (tag
   `layouts-scored`), killed at about 01:31:25 when the terminal was closed. `option1` had finished its 20 cases, `option2` had just started and
   `combined` had not begun.
2. **Partial output.** No result file was written: the tool writes `results/layouts.json`, `layouts.md` and
   `layouts-runs.log` only after all three configurations finish. The `option1` scores existed only in memory
   and were lost. The log held progress dots and one line of reader counts (`option1`: 20 cases, 0 model calls,
   124 documents under `rules`, 100 under `profile`), no metric. No sign was found that anyone saw a score. Two caches were left on disk:
   OCR text of the fax pages and one model answer.
3. **Rerun.** Started 01:52:52 EST the same day at the same commit `58f448b` (tag
   `layouts-scored`), with the same code (nothing under
   `packages/` changed since `4e479f4`), seed 739204, onboarded profiles and model (`qwen2.5:7b`). Before it
   started, the set was regenerated from the seed and matched the manifest hashes and the truth files on disk.
   The rerun reused the two caches; both are keyed by input, so they hold what the same code had
   already read. It finished at 11:28:41 EST with exit code 0. The Mac slept with its lid closed from 04:06 to
   11:17, which paused the run, so the recorded 34,547 seconds is not compute time.
4. The rerun is the only completed scoring of this set.
5. The branch was later rebased to add CI, which changed its commit IDs. The tags `layouts-freeze` (`4e479f4`) and
   `layouts-scored` (`58f448b`) keep the original commits.

## Results

Full tables: [results/layouts.md](../results/layouts.md). On the text/PDF half, `option1` met all of its targets.
`option2` **missed one: citation validity 0.950 (1169/1230) against 0.98**, and met the rest. `combined` met all
of its targets (it has no recall target). The dev regression check passed before the seed and after onboarding.

## Changes after results

None. No metric, rule, target, code or profile was changed after the results were seen.
