# Case Guide Copilot

A portfolio project that reviews **sample** personal-injury medical records: it builds a cited medical
chronology, flags gaps in treatment, pre-existing conditions and contradictions, and pushes results to a
**mock** case-management system. Built in phases, one pull request each.

History recreated on Dec 30, 2026 to remove tool attribution lines; commit contents and dates unchanged; old-to-new ID map in docs/commit-map.md.

## Headline result: held-out cases, scored once

The extraction pipeline (rules only) on 20 held-out sample cases it was never tuned on, next to the 40 dev
cases used to build it. Produced by `pnpm results:compare` from the committed result files.

| Metric | Target | Dev (40, used for building) | Held-out (20, scored once) |
|---|---|---|---|
| Visits found (recall) | ≥ 0.90 | 0.988 [0.977-0.996] | 0.989 [0.977-1.000] |
| Visits found (precision) | ≥ 0.95 | 1.000 [1.000-1.000] | 1.000 [1.000-1.000] |
| Provider correct | ≥ 0.90 | 0.991 [0.983-0.998] | 0.977 [0.958-0.993] |
| ICD-10 codes (recall) | ≥ 0.90 | 0.960 [0.940-0.977] | 0.941 [0.904-0.975] |
| ICD-10 codes (precision) | ≥ 0.95 | 0.997 [0.991-1.000] | 0.994 [0.986-1.000] |
| CPT codes (recall) | ≥ 0.90 | 0.971 [0.957-0.983] | 0.976 [0.956-0.993] |
| CPT codes (precision) | ≥ 0.95 | 0.998 [0.994-1.000] | 0.994 [0.980-1.000] |
| Bill lines (recall) | ≥ 0.90 | 0.963 [0.915-0.991] | 0.978 [0.963-0.990] |
| Bill lines (precision) | ≥ 0.95 | 0.999 [0.997-1.000] | 1.000 [1.000-1.000] |
| Citations valid | ≥ 0.98 | 0.997 [0.995-0.999] | 0.994 [0.990-0.998] |
| Treatment gaps found | ≥ 0.90 | 1.000 (18/18) [0.824-1.000] | 0.889 (8/9) [0.565-0.980] ✗ |
| Pre-existing conditions found | ≥ 0.85 | 1.000 (16/16) [0.806-1.000] | 1.000 (8/8) [0.676-1.000] |
| Contradictions found |  | 0.950 (19/20) [0.764-0.991] | 1.000 (10/10) [0.722-1.000] |
| Specials exact to the cent | | 38/40 [0.835-0.986] | 19/20 [0.764-0.991] |
| Specials median abs error | $0.00 | $0.00 | $0.00 |

Configuration: rules. Brackets: 95% CI (case-level bootstrap; Wilson where a count is shown). ✗ = pre-registered target missed.
Sources: results/dev.json (uncommitted changes on top of commit aaf6280); results/holdout.json (commit 143e327).

- The held-out set was scored exactly once, at frozen commit `143e327`, with the metrics and targets
  pre-registered in [docs/eval-plan.md](docs/eval-plan.md). Nothing was changed after seeing it.
- One target was missed: treatment gaps, 8 of 9. The missed gap was flagged with the wrong end date
  because OCR lost one visit's date line on a scanned page (details below).
- **This is an upper bound.** Held-out cases share the generator's document layouts with dev cases.

### Realistic estimate: unseen layouts and fax noise

The same frozen pipeline on a stress set of 10 cases written in **two document templates its rules never
saw** (different titles, labels, date and money formats, bill column order), about two thirds of them
delivered as noisy fax scans. Scored once (`pnpm eval:stress`, commit `7796027`).

| Metric | Target | Held-out: upper bound (20, same layouts) | Stress: realistic estimate (10, new layouts + fax) | Change |
|---|---|---|---|---|
| Visits found (recall) | ≥ 0.90 | 0.989 [0.977-1.000] | 0.000 [0.000-0.000] ✗ | -0.989 |
| Visits found (precision) | ≥ 0.95 | 1.000 [1.000-1.000] | n/a (nothing extracted) | n/a |
| Provider correct | ≥ 0.90 | 0.977 [0.958-0.993] | n/a (nothing extracted) | n/a |
| ICD-10 codes (recall) | ≥ 0.90 | 0.941 [0.904-0.975] | 0.000 [0.000-0.000] ✗ | -0.941 |
| ICD-10 codes (precision) | ≥ 0.95 | 0.994 [0.986-1.000] | n/a (nothing extracted) | n/a |
| CPT codes (recall) | ≥ 0.90 | 0.976 [0.956-0.993] | 0.000 [0.000-0.000] ✗ | -0.976 |
| CPT codes (precision) | ≥ 0.95 | 0.994 [0.980-1.000] | n/a (nothing extracted) | n/a |
| Bill lines (recall) | ≥ 0.90 | 0.978 [0.963-0.990] | 0.000 [0.000-0.000] ✗ | -0.978 |
| Bill lines (precision) | ≥ 0.95 | 1.000 [1.000-1.000] | n/a (nothing extracted) | n/a |
| Citations valid | ≥ 0.98 | 0.994 [0.990-0.998] | n/a (nothing extracted) | n/a |
| Treatment gaps found | ≥ 0.90 | 0.889 (8/9) [0.565-0.980] ✗ | 0.000 (0/5) [0.000-0.434] ✗ | -0.889 |
| Pre-existing conditions found | ≥ 0.85 | 1.000 (8/8) [0.676-1.000] | 0.000 (0/4) [0.000-0.490] ✗ | -1.000 |
| Contradictions found |  | 1.000 (10/10) [0.722-1.000] | 0.000 (0/5) [0.000-0.434] | -1.000 |
| Specials exact to the cent | | 19/20 [0.764-0.991] | 0/10 [0.000-0.278] | -0.950 |
| Specials median abs error | $0.00 | $0.00 | $5656.27 | +$5656.27 |

Configuration: rules. Brackets: 95% CI (case-level bootstrap; Wilson where a count is shown). ✗ = pre-registered target missed.
Sources: results/holdout.json (commit 143e327); results/stress.json (commit 7796027).

**It drops to zero.** The pipeline reads the stress documents (text and PDF lines arrive 100% intact), but
none of the new titles, labels (`DOS:`, `Encounter date:`) or date formats (`02-Apr-2025`, `2025-04-02`)
match its rules, so it opens no visits and no bills; the local model is only consulted inside sections the
rules already recognise, so it never ran. Fax noise is a second, separate loss: OCR places only 21.6% of fax
lines on the right line, against 98.8% on the dev scans (`pnpm eval:ingest:stress`, `pnpm eval:ingest`).

### Unseen layouts after the fix (B3): 20 new cases, scored once

Four new document layouts, generated from a seed given only after the code was frozen (`6eed160`), with targets
written down first ([plan](docs/eval-plan-layouts.md)). `option1` = built-in rules plus a source profile per
layout, no model. `option2` = rules plus a local model, no profiles. `combined` = both.

**Text and PDF half (10 cases)**

| Metric | Target (option1 / option2 / combined) | option1 | option2 | combined |
|---|---|---|---|---|
| Visits found (recall) | ≥ 0.90 / ≥ 0.60 / - | 0.912 [0.870-0.949] ✓ | 0.980 [0.950-1.000] ✓ | 1.000 [1.000-1.000] |
| Visits found (precision) | ≥ 0.95 / ≥ 0.95 / ≥ 0.95 | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ |
| ICD-10 codes (recall) | ≥ 0.90 / ≥ 0.60 / - | 0.926 [0.865-0.966] ✓ | 0.848 [0.726-0.941] ✓ | 0.993 [0.976-1.000] |
| ICD-10 codes (precision) | ≥ 0.95 / ≥ 0.95 / ≥ 0.95 | 0.996 [0.985-1.000] ✓ | 0.996 [0.985-1.000] ✓ | 0.996 [0.987-1.000] ✓ |
| CPT codes (recall) | ≥ 0.90 / ≥ 0.60 / - | 0.951 [0.923-0.973] ✓ | 0.902 [0.824-0.957] ✓ | 1.000 [1.000-1.000] |
| CPT codes (precision) | ≥ 0.95 / ≥ 0.95 / ≥ 0.95 | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ |
| Bill lines (recall) | ≥ 0.90 / ≥ 0.60 / - | 1.000 [1.000-1.000] ✓ | 0.853 [0.637-0.989] ✓ | 1.000 [1.000-1.000] |
| Bill lines (precision) | ≥ 0.95 / ≥ 0.95 / ≥ 0.95 | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ |
| Citations valid | ≥ 0.98 / ≥ 0.98 / ≥ 0.98 | 1.000 [1.000-1.000] ✓ | 0.950 [0.912-0.978] ✗ | 0.998 [0.995-1.000] ✓ |
| Code on the right visit | ≥ 0.95 / ≥ 0.95 / ≥ 0.95 | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ | 1.000 [1.000-1.000] ✓ |
| Provider correct | - / - / - | 1.000 [1.000-1.000] | 0.993 [0.979-1.000] | 0.993 [0.979-1.000] |
| Treatment gaps found | - / - / - | 0.750 (3/4) [0.301-0.954] | 0.750 (3/4) [0.301-0.954] | 1.000 (4/4) [0.510-1.000] |
| Pre-existing conditions found | - / - / - | 0.000 (0/6) [0.000-0.390] | 1.000 (6/6) [0.610-1.000] | 0.667 (4/6) [0.300-0.903] |
| Contradictions found | - / - / - | 0.000 (0/1) [0.000-0.793] | 1.000 (1/1) [0.207-1.000] | 1.000 (1/1) [0.207-1.000] |
| Specials exact to the cent | - | 10/10 | 6/10 | 10/10 |
| Specials median abs error | - | $0.00 | $0.00 | $0.00 |

**Fax half (10 cases): reported, no targets**

| Metric | Target (option1 / option2 / combined) | option1 | option2 | combined |
|---|---|---|---|---|
| Visits found (recall) | - | 0.000 [0.000-0.000] | 0.104 [0.058-0.154] | 0.104 [0.058-0.154] |
| Visits found (precision) | - | n/a (nothing to score) | 0.700 [0.500-1.000] | 0.700 [0.500-1.000] |
| ICD-10 codes (recall) | - | 0.000 [0.000-0.000] | 0.026 [0.014-0.039] | 0.026 [0.014-0.039] |
| ICD-10 codes (precision) | - | n/a (nothing to score) | 0.800 [0.556-1.000] | 0.800 [0.556-1.000] |
| CPT codes (recall) | - | 0.000 [0.000-0.000] | 0.027 [0.007-0.049] | 0.027 [0.007-0.049] |
| CPT codes (precision) | - | n/a (nothing to score) | 0.467 [0.286-1.000] | 0.467 [0.286-1.000] |
| Bill lines (recall) | - | 0.000 [0.000-0.000] | 0.034 [0.015-0.054] | 0.034 [0.015-0.054] |
| Bill lines (precision) | - | n/a (nothing to score) | 0.714 [0.500-0.889] | 0.714 [0.500-0.889] |
| Citations valid | - | n/a (nothing to score) | 0.525 [0.461-0.580] | 0.525 [0.461-0.580] |
| Code on the right visit | - | n/a (nothing to score) | 0.714 [0.526-1.000] | 0.714 [0.526-1.000] |
| Provider correct | - | n/a (nothing to score) | 0.714 [0.583-0.900] | 0.714 [0.583-0.900] |
| Treatment gaps found | - | 0.000 (0/6) [0.000-0.390] | 0.000 (0/6) [0.000-0.390] | 0.000 (0/6) [0.000-0.390] |
| Pre-existing conditions found | - | 0.000 (0/2) [0.000-0.658] | 0.000 (0/2) [0.000-0.658] | 0.000 (0/2) [0.000-0.658] |
| Contradictions found | - | 0.000 (0/7) [0.000-0.354] | 0.571 (4/7) [0.250-0.842] | 0.571 (4/7) [0.250-0.842] |
| Specials exact to the cent | - | 0/10 | 0/10 | 0/10 |
| Specials median abs error | - | $5897.25 | $3362.80 | $3362.80 |

Brackets: 95% CI. ✓/✗: against the pre-registered target. Source: results/layouts.json (commit `a97f44d`, tag
`layouts-scored`).

- **One target was missed:** `option2` citation validity, 0.950 against 0.98. All other targets were met.
- **Fax is not solved.** `option1` extracts nothing from fax, and the model finds about 10% of visits, with
  only about half of its citations valid. On fax, `combined` scores the same as `option2`.
- **Weak spots without a target here:** `option1` found none of the 6 pre-existing conditions. The model
  configurations raise false flags: 21 false contradictions for `option2` and 4 for `combined` (1 real one),
  and 10 and 1 false pre-existing conditions.
- **Onboarding was AI-assisted, and its time is AI working time, not human time:** 0.4 to 0.6 minutes per layout
  (target ≤ 2 h). The timer covered an AI coding tool reading one clean sample case, writing the profile and
  checking it against that sample's ground truth. It did not cover building the profile engine and format,
  practising on layouts from test seeds before the freeze, about half a minute of tool setup before the first
  timer (including a no-profile score check on family A's sample), or any human review; no person worked on
  the profiles during the timed windows. It is not an estimate for onboarding a real source.
- **The first scored run was interrupted.** Closing the terminal killed it after about two minutes, with only
  `option1` finished. No result file was written and its log shows no scores, only progress and
  document counts; cached OCR text and one cached model answer remained. The rerun used identical code, seed,
  profiles and model, reused those caches, and is the only completed scoring
  ([run record](docs/eval-plan-layouts.md#run-record-first-scored-run-interrupted-then-rerun)).

### What the held-out and stress results mean

The held-out numbers measure a pipeline tuned to known document sources. Each new source
(a hospital system, a billing vendor) needs its own layout rules before the numbers above apply, and
heavily degraded faxes need better imaging or a different OCR approach. Per-source configuration is what
PR C's Case Guides are for; this result is the baseline they have to move.


| Phase | What | Status |
|---|---|---|
| A | Sample case generator and ground truth | done |
| B | Extraction agent and cited chronology | done (B1: headline, B2: stress set and ICD-10-CM check) |
| B3 | Unseen layouts: source profiles, model fallback, new evaluation set | scored: one target missed, fax half still poor ([plan and run record](docs/eval-plan-layouts.md)) |
| C | Case Guides (per-firm config) and onboarding CLI | planned |
| D | Case-management connector (mock) | planned |
| E | Voice intake agent | planned |
| F | Web UI | planned |
| G | Customer-facing kit | planned |
| H | README, CI, deploy | CI done (type check and tests on every push and PR); rest planned |

## Sample cases

`pnpm gen` writes 60 invented PI cases (motor vehicle and slip and fall) to `data/generated/`. No real
patient or client data is used anywhere. Each case has 7 to 14 documents: ER record, imaging reports,
specialist notes, physical therapy notes, a pharmacy record and itemized bills. Each document is
delivered as plain text, a digital PDF, or a scanned-looking image (PNG pages plus an image-only PDF).

Every planted fact is recorded in `truth/<case>.json` with the exact document, page and line where it
appears: visit dates, providers, ICD-10 diagnosis codes, CPT procedure codes, billed amounts, total
medical specials, 30+ day treatment gaps, pre-existing conditions and contradictions between documents.
Planted properties are assigned by quota within each split, so the held-out set always has positives.

Counts below come from `pnpm gen --manifest-only`:

```
                                    dev      holdout          all
cases                                40           20           60
motor vehicle                        24           12           36
documents                           451          218          669
  text / pdf / scan         186/157/108     88/74/56  274/231/164
pages                               521          249          770
encounters                          574          266          840
diagnosis mentions                 1080          511         1591
procedure mentions                 1087          495         1582
bill lines                         1183          540         1723
cases with gap >= 30d                18            9           27
cases with pre-existing              16            8           24
cases with contradiction             14            7           21
contradictions                       20           10           30
documents per case: min 7, max 14
```

The split is fixed: 40 dev cases for building, 20 held-out cases scored once. `data/manifest.json`
holds a hash of every case, and the tests fail if the generator output changes, so the held-out set
cannot drift without a visible diff. The metrics and targets are fixed in advance in
[docs/eval-plan.md](docs/eval-plan.md).

## Cited chronology (PR B)

`pnpm extract PI-001` reads one case's delivered files and prints its medical chronology: date, provider,
diagnoses (ICD-10), treatment (CPT), cost, and the document, page and line behind every entry. It then
flags treatment gaps of 30+ days, pre-existing conditions and contradictions, and totals the medical
specials. Add `--llm` to use the local model for hard fields, and `--json out.json` to save the result.

```
documents ──► ingest ──────────────► rules ─────────────► local model ─────► citation check ──► chronology + flags
              text: lines             labels, codes,      (Ollama, only       value must be on
              PDF: pdf.js text layer   bill rows, OCR      lines the rules     the cited line,
              scan: Tesseract word     repairs ($ → S)     could not read)     else dropped
              boxes, deskewed, line
              number from position
```

- The pipeline only sees `cases/<id>/`: the delivered files. A test runs it from a folder with no truth
  files, and another checks that its source never refers to them.
- Every shown value cites a line. If the cited line does not contain the value (after folding common OCR
  confusions such as `$` for `S`), the value or the whole entry is dropped.
- The local model is `qwen2.5:7b` through Ollama, temperature 0, with answers cached by prompt hash so a
  rerun is identical. No hosted model is used.
- After inspecting **dev** errors, I added deterministic OCR repairs to the rules (leading `S` read as
  `$`, `§` or `5`; `Dx:` read as `px:`; debris around bill rows) and made code grounding exact. The model
  was poor at character-level repair (it turned `$13.4XXD` into `S34.4XXD`), so it is now only asked about
  lines the rules still cannot read.

### Dev results (40 cases, used for building)

`pnpm eval --split dev` (needs `pnpm gen` first; full table in [results/dev.md](results/dev.md)):

| Metric | Target | rules | rules + model |
|---|---|---|---|
| encounter.recall | >= 0.90 | 0.988 (0.977-0.996) | 0.988 (0.977-0.996) |
| encounter.precision | >= 0.95 | 1.000 (1.000-1.000) | 1.000 (1.000-1.000) |
| provider.accuracy | >= 0.90 | 0.991 (0.983-0.998) | 0.991 (0.983-0.998) |
| diagnosis.recall | >= 0.90 | 0.960 (0.940-0.977) | 0.964 (0.945-0.980) |
| diagnosis.precision | >= 0.95 | 0.997 (0.991-1.000) | 0.997 (0.991-1.000) |
| procedure.recall | >= 0.90 | 0.971 (0.957-0.983) | 0.974 (0.962-0.986) |
| procedure.precision | >= 0.95 | 0.998 (0.994-1.000) | 0.998 (0.994-1.000) |
| bill_line.recall | >= 0.90 | 0.963 (0.915-0.991) | 0.966 (0.919-0.993) |
| bill_line.precision | >= 0.95 | 0.999 (0.997-1.000) | 0.999 (0.997-1.000) |
| citation.validity | >= 0.98 | 0.997 (0.995-0.999) | 0.996 (0.993-0.998) |
| gap.recall | >= 0.90 | 1.000 (0.824-1.000) | 1.000 (0.824-1.000) |
| pre_existing.recall | >= 0.85 | 1.000 (0.806-1.000) | 1.000 (0.806-1.000) |
| contradiction.recall |  | 0.950 (0.764-0.991) | 0.950 (0.764-0.991) |
| specials: median abs error / cases exact | $0.00 | $0.00 / 38 of 40 | $0.00 / 39 of 40 |

Intervals are 95%: case-level bootstrap for item metrics, Wilson for gap, pre-existing and contradiction
recall. Text and digital PDF documents score 1.000 on every field; all losses are on scans.

### Held-out results (20 cases, scored once)

Run once on 2026-12-27 at commit `143e327` (clean tree, pushed before the run), with
`pnpm eval:holdout`. Full table and per-format breakdown: [results/holdout.md](results/holdout.md);
raw per-case scores: [results/holdout.json](results/holdout.json); run log:
[results/holdout-runs.log](results/holdout-runs.log).

| Metric | Target | rules | rules + model |
|---|---|---|---|
| encounter.recall | >= 0.90 | 0.989 (0.977-1.000) ✓ | 0.989 (0.977-1.000) ✓ |
| encounter.precision | >= 0.95 | 1.000 (1.000-1.000) ✓ | 1.000 (1.000-1.000) ✓ |
| provider.accuracy | >= 0.90 | 0.977 (0.958-0.993) ✓ | 0.977 (0.958-0.993) ✓ |
| diagnosis.recall | >= 0.90 | 0.941 (0.904-0.975) ✓ | 0.943 (0.905-0.978) ✓ |
| diagnosis.precision | >= 0.95 | 0.994 (0.986-1.000) ✓ | 0.994 (0.986-1.000) ✓ |
| procedure.recall | >= 0.90 | 0.976 (0.956-0.993) ✓ | 0.976 (0.956-0.993) ✓ |
| procedure.precision | >= 0.95 | 0.994 (0.980-1.000) ✓ | 0.994 (0.980-1.000) ✓ |
| bill_line.recall | >= 0.90 | 0.978 (0.963-0.990) ✓ | 0.991 (0.983-0.998) ✓ |
| bill_line.precision | >= 0.95 | 1.000 (1.000-1.000) ✓ | 1.000 (1.000-1.000) ✓ |
| citation.validity | >= 0.98 | 0.994 (0.990-0.998) ✓ | 0.991 (0.984-0.997) ✓ |
| gap.recall | >= 0.90 | 0.889 (0.565-0.980) **✗ missed** | 0.889 (0.565-0.980) **✗ missed** |
| pre_existing.recall | >= 0.85 | 1.000 (0.676-1.000) ✓ | 1.000 (0.676-1.000) ✓ |
| contradiction.recall |  | 1.000 (0.722-1.000) | 1.000 (0.722-1.000) |
| specials: median abs error / cases exact | $0.00 | $0.00 ✓ / 19 of 20 | $0.00 ✓ / 19 of 20 |

**Missed target: gap recall, 8 of 9 (0.889, Wilson 95% CI 0.565-0.980) against 0.90.** In case PI-060 the
47-day gap was flagged, but OCR lost the date line of one physical therapy visit in a scanned note, so the
gap was reported as ending at the next visit (51 days). The pre-registered match rule needs the same start
and end dates, so this counts as one miss and one false positive. The rule and target are unchanged.

Other notes:
- Text and digital PDF documents again score 1.000 on every field. All losses are on scans: scan
  diagnosis recall is 0.786 (rules) and 0.793 (with the model).
- The local model adds little: +0.002 diagnosis recall and +0.013 bill-line recall, and it slightly lowers
  citation validity (0.994 to 0.991) because its repairs on scans are cited less exactly.
- Held-out cases come from the same templates as dev cases, so these numbers are an upper bound for real
  records (see Limits).
- With 9 gaps, 8 pre-existing conditions and 10 contradictions, those intervals are wide.

### ICD-10-CM codes checked against the official list (PR B2)

`pnpm codes:fetch` downloads the CMS FY2027 ICD-10-CM release (public domain; 6.4 MB, so not committed),
checks its SHA-256 and extracts the code list into `data/reference/`. `pnpm codes:audit` then checks every
code the frozen pipeline extracts. Report only: nothing in the pipeline or any score changed.

### ICD-10-CM check against the official CMS list (FY2027, 74,879 billable codes)

| Split | Config | Codes extracted | Valid format | Real codes | **Valid format, not a real code** | Real code, not planted for that visit |
|---|---|---|---|---|---|---|
| dev | rules | 1056 | 1056 | 1056 | **0** | 0 |
| dev | rules+llm | 1060 | 1060 | 1060 | **0** | 0 |
| holdout | rules | 492 | 492 | 490 | **2** | 0 |
| holdout | rules+llm | 493 | 493 | 491 | **2** | 0 |
| stress | rules | 0 | 0 | 0 | **0** | 0 |
| stress | rules+llm | 0 | 0 | 0 | **0** | 0 |

Planted (ground-truth) codes: 1921 of 1921 are real billable codes.
Examples, holdout rules: S13.4KXD (PI-014 D04 p2 l15); G39.012A (PI-036 D02 p1 l18)
Examples, holdout rules+llm: S13.4KXD (PI-014 D04 p2 l15); G39.012A (PI-036 D02 p1 l18)

Both invalid codes are OCR misreads on held-out scans (`K` read for `X`, `G` for `S`) that the format check
let through; both were already counted as false positives in the held-out precision. Checking against the
official list would have caught them. It is not part of the scored pipeline, because adding it after the
held-out run would mean the held-out numbers no longer describe the code that produced them.

## Run

```
corepack enable
pnpm install
pnpm gen          # text, PDFs and scans, about 40 s
pnpm gen --no-render   # text and truth only, under 1 s
pnpm test
pnpm extract PI-001          # one chronology (add --llm for the local model)
pnpm eval --split dev         # score dev cases, both configurations
pnpm eval:holdout             # held-out, once: refuses to overwrite results/holdout.json
pnpm results:compare          # dev vs held-out table from the committed result files
pnpm gen:stress               # 10 stress cases in two unseen layouts with fax noise
pnpm eval:stress              # stress set, once: refuses to overwrite results/stress.json
pnpm codes:fetch              # official CMS ICD-10-CM list into data/reference/ (checksum verified)
pnpm codes:audit              # extracted codes vs the official list
```

`pnpm install` also turns on a commit-msg hook that refuses co-author lines and AI vendor names. CI checks the same.

Requires Node 20+ and the Tesseract CLI. The rules + model configuration needs Ollama running locally
with `qwen2.5:7b` pulled (`ollama pull qwen2.5:7b`).

## Limits

- **Faxes are the main unsolved limit.** On the 10 fax cases of the unseen-layout set, source profiles alone
  (`option1`) extracted nothing. With the model fallback (`option2` and `combined`, same scores) recall was 0.104
  for visits, 0.026 for ICD-10 codes, 0.027 for CPT codes and 0.034 for bill lines, and only 0.525 of citations
  were valid. Do not rely on this pipeline for faxed records from new sources.
- Sample data only. All cases come from one generator's templates, so held-out cases are new content,
  not new document layouts.
- Scanned pages are simulated (skew, specks, uneven ink), milder than many real faxes.
- The rules are written against this generator's document layouts. Real records from other systems
  would need new rules or more model work, and scores would be lower.
- The scored pipeline checks code shape (including the ICD-10-CM 7th character), not the official list.
  The separate audit against the CMS list found 2 extracted codes that are not real codes.
- On unseen document layouts the built-in rules alone extracted nothing (stress set above). New sources need a
  source profile or the model fallback (B3 above), and fax scans of new layouts are still mostly unread.

## Still open

- **Fax image cleanup (the main open problem).** Fax-quality OCR places only 21.6% of lines correctly. Image cleanup before OCR
  (upscaling, denoising, thresholding) is a separate piece of work and is not planned yet. The unseen-layout
  evaluation reports its fax half without targets for this reason.
- **Pre-existing conditions in `combined` (B3).** On the text/PDF half, `combined` found 4 of 6 and `option2` 6 of 6.
  The fallback runs only on documents that neither the rules nor a profile could read. In both missed cases
  (NL-D2, NL-D6) the family D profile read the specialist note but not its history line, which ends with a date
  (`, since 2021`) that the profile's pattern does not allow, so the model never saw that document. The onboarding
  sample had no such line. This is a design fix for later, such as letting the model check sections a profile left
  unread. It was not tuned here, because these cases have already been scored.
- **Model fallback citations (B3).** `option2` missed its citation target (0.950 against 0.98); not fixed yet.

---

Independent portfolio project by Akila Lourdes Miriyala Francis. Sample data only. Not affiliated with any company.
