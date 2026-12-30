### Dev regression check (after onboarding): PASS

40 dev cases, original layouts. Baseline: results/dev.json (PR B, commit fa04783). Rule: no metric drops by more than 0.01.

| Metric | option1 vs rules | option2 vs rules+llm | combined vs rules+llm |
|---|---|---|---|
| encounter.recall | 0.988 → 0.988 (+0.000) | 0.988 → 0.991 (+0.003) | 0.988 → 0.991 (+0.003) |
| encounter.precision | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) |
| provider.accuracy | 0.991 → 0.991 (+0.000) | 0.991 → 0.991 (+0.000) | 0.991 → 0.991 (+0.000) |
| diagnosis.recall | 0.960 → 0.960 (+0.000) | 0.964 → 0.964 (+0.000) | 0.964 → 0.964 (+0.000) |
| diagnosis.precision | 0.997 → 0.997 (+0.000) | 0.997 → 0.997 (+0.000) | 0.997 → 0.997 (+0.000) |
| procedure.recall | 0.971 → 0.971 (+0.000) | 0.974 → 0.976 (+0.002) | 0.974 → 0.976 (+0.002) |
| procedure.precision | 0.998 → 0.998 (+0.000) | 0.998 → 0.998 (+0.000) | 0.998 → 0.998 (+0.000) |
| bill_line.recall | 0.963 → 0.963 (+0.000) | 0.966 → 0.966 (+0.000) | 0.966 → 0.966 (+0.000) |
| bill_line.precision | 0.999 → 0.999 (+0.000) | 0.999 → 0.999 (+0.000) | 0.999 → 0.999 (+0.000) |
| citation.validity | 0.997 → 0.997 (+0.000) | 0.996 → 0.995 (-0.000) | 0.996 → 0.995 (-0.000) |
| gap.recall | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) |
| pre_existing.recall | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) | 1.000 → 1.000 (+0.000) |
| contradiction.recall | 0.950 → 0.950 (+0.000) | 0.950 → 0.950 (+0.000) | 0.950 → 0.950 (+0.000) |
| specials.exact_share | 0.950 → 0.950 (+0.000) | 0.975 → 0.975 (+0.000) | 0.975 → 0.975 (+0.000) |

Documents read by: option1 {"rules":451}; option2 {"rules":448,"fallback":3}; combined {"rules":448,"fallback":3}.
