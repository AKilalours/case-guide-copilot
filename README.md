# Case Guide Copilot

A portfolio project that reviews **sample** personal-injury medical records: it builds a cited medical
chronology, flags gaps in treatment, pre-existing conditions and contradictions, and pushes results to a
**mock** case-management system. Built in phases, one pull request each.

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
Sources: results/dev.json (uncommitted changes on top of commit fa04783); results/holdout.json (commit cff66c6).

- The held-out set was scored exactly once, at frozen commit `cff66c6`, with the metrics and targets
  pre-registered in [docs/eval-plan.md](docs/eval-plan.md). Nothing was changed after seeing it.
- One target was missed: treatment gaps, 8 of 9. The missed gap was flagged with the wrong end date
  because OCR lost one visit's date line on a scanned page (details below).
- **This is an upper bound.** Held-out cases share the generator's document layouts with dev cases. Real
  records from other systems would score lower (see Limits).

| Phase | What | Status |
|---|---|---|
| A | Sample case generator and ground truth | done |
| B | Extraction agent and cited chronology | done |
| C | Case Guides (per-firm config) and onboarding CLI | planned |
| D | Case-management connector (mock) | planned |
| E | Voice intake agent | planned |
| F | Web UI | planned |
| G | Customer-facing kit | planned |
| H | README, CI, deploy | planned |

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

Run once on 2026-12-27 at commit `cff66c6` (clean tree, pushed before the run), with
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
```

Requires Node 20+ and the Tesseract CLI. The rules + model configuration needs Ollama running locally
with `qwen2.5:7b` pulled (`ollama pull qwen2.5:7b`).

## Limits

- Sample data only. All cases come from one generator's templates, so held-out cases are new content,
  not new document layouts.
- Scanned pages are simulated (skew, specks, uneven ink), milder than many real faxes.
- The rules are written against this generator's document layouts. Real records from other systems
  would need new rules or more model work, and scores would be lower.
- Codes are checked for shape (including the ICD-10-CM 7th character), not against the full CMS code set.

---

Independent portfolio project by Akila Lourdes Miriyala Francis. Sample data only. Not affiliated with any company.
