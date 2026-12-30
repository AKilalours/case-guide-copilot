### Unseen layouts: evaluation set, scored once

#### text/PDF half (10 cases)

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

#### fax half (10 cases): reported, no targets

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

Documents read by: option1 {"rules":124,"profile":100}; option2 {"fallback":207,"rules":17}; combined {"fallback":110,"rules":14,"profile":100}. Model calls: option1 0, option2 258, combined 143.
Brackets: 95% CI (case-level bootstrap; Wilson where a count is shown). ✓/✗ against the pre-registered target (text/PDF half only). Combined has no recall target.

Onboarding time per source (AI-assisted, wall clock, target ≤ 120 minutes): A 0.6 min ✓, B 0.4 min ✓, C 0.4 min ✓, D 0.4 min ✓
