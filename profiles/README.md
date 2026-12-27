# Source profiles

A source profile teaches the pipeline one document source's layout using configuration only, with no code.
Each `*.yaml` file in this folder is one source. Profiles are written during onboarding (see
[docs/eval-plan-layouts.md](../docs/eval-plan-layouts.md)): `pnpm onboard:start <family>`, read the onboarding
sample with `pnpm onboard:show <family>`, write the profile, check it, then `pnpm onboard:stop <family>`.
Onboarding in this project is **AI-assisted**: profiles are written with an AI coding tool, not by hand.

## How a document is read

1. **Built-in rules** (the layouts the pipeline was built on).
2. **A source profile.** A profile applies if one of the document's first six lines is one of its titles.
   Titles are shared between sources, so every matching profile reads the document. The one that reads the
   most facts (visits, codes, bill lines, totals, history entries) is used, and only if it reads **more**
   than the built-in rules.
3. **The local-model fallback** (configurations `option2` and `combined`), only if neither read anything.

Every value is still checked against its cited line. A value the line does not contain is dropped.

## Format

```yaml
source: Short description of the source
titles:                    # document titles exactly as printed, per document type
  er_visit: [EMERGENCY CARE NOTE]
  imaging_report: [X-RAY / CT REPORT, MRI RESULT]
  specialist_note: [Specialist Evaluation, RETURN VISIT]
  pt_note: [Physical Rehab Evaluation, Therapy Progress Log]
  pharmacy_record: [PHARMACY PROFILE]
  itemized_bill: [Charge Detail]
date_format: M/D/YY        # or a list. Tokens: YYYY YY MM M DD D Month Mon; other characters are literal
labels:                    # field labels as printed; the value follows ":", " - " or a space
  visit_date: [Encounter date, Exam date]
  provider: [Attending, Radiologist, Treating doctor, Therapist]
  injury_date: [Accident date]
  mechanism: [Mechanism]
  side: [Side]             # value like "right knee"
  total: [Amount due]
sections:                  # section headers; only "history" changes how lines are read
  diagnoses: [Clinical diagnoses]
  procedures: [Services provided]
  history: [Past history]
  other: [Complaint, Narrative]
patterns:                  # regular expressions with named groups, matched against the line with
                           # runs of spaces collapsed to one, case-insensitive
  diagnosis: '^(?<description>.+?) \(ICD-10 (?<code>[A-Z]\d{2}(?:\.[0-9A-Z]{1,4})?)\)$'
  procedure: '^(?<description>.+?) / (?<code>\d{5}) / units (?<units>\d+)$'
  bill_line: '^(?<date>\d{1,2}/\d{1,2}/\d{2}) (?<code>\d{5}) .+? (?<units>\d+) (?<amount>[\d,]+\.\d{2} USD)$'
  pharmacy_line: '^(?<date>\d{1,2}/\d{1,2}/\d{2}) #\d+ .+? (?<amount>[\d,]+\.\d{2} USD)$'
  history: '^(?<description>.+?) \((?<code>[A-Z]\d{2}\.[0-9A-Z]{1,4})\)'
  denial: 'prior (?<region>neck|low back|knee|shoulder|wrist|ankle) injury'
```

- A visit opens when a `visit_date` label and a `provider` label have both been read. Diagnosis and
  procedure lines after that belong to it.
- Diagnosis codes must pass the ICD-10-CM shape check (injury codes need the 7th character); CPT codes must
  be five digits.
- A broken profile (unknown key, invalid regular expression) stops the run with an error naming the file.

Sample data only. Profiles here describe invented document layouts, not any real system.
