# Case Guide Copilot

A portfolio project that reviews **sample** personal-injury medical records: it builds a cited medical
chronology, flags gaps in treatment, pre-existing conditions and contradictions, and pushes results to a
**mock** case-management system. Built in phases, one pull request each.

| Phase | What | Status |
|---|---|---|
| A | Sample case generator and ground truth | this PR |
| B | Extraction agent and cited chronology | planned |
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

## Run

```
corepack enable
pnpm install
pnpm gen          # text, PDFs and scans, about 40 s
pnpm gen --no-render   # text and truth only, under 1 s
pnpm test
```

Requires Node 20+. The OCR legibility test runs only when the Tesseract CLI is installed.

## Limits

- Sample data only. All cases come from one generator's templates, so held-out cases are new content,
  not new document layouts.
- Scanned pages are simulated (skew, specks, uneven ink), milder than many real faxes.

---

Independent portfolio project by Akila Lourdes Miriyala Francis. Sample data only. Not affiliated with any company.
