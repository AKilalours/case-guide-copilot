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
