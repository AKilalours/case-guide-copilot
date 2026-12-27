### Stress (new layouts, fax noise) results

Cases: 10. 95% intervals: case-level bootstrap (2,000 resamples, seed 1) or Wilson, as marked.

| Metric | Target | rules (95% CI) | rules+llm (95% CI) | n |
|---|---|---|---|---|
| encounter.precision | >= 0.95 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| encounter.recall | >= 0.90 | 0.000 (0.000-0.000) ✗ | 0.000 (0.000-0.000) ✗ | 144 |
| diagnosis.precision | >= 0.95 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| diagnosis.recall | >= 0.90 | 0.000 (0.000-0.000) ✗ | 0.000 (0.000-0.000) ✗ | 302 |
| procedure.precision | >= 0.95 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| procedure.recall | >= 0.90 | 0.000 (0.000-0.000) ✗ | 0.000 (0.000-0.000) ✗ | 271 |
| bill_line.precision | >= 0.95 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| bill_line.recall | >= 0.90 | 0.000 (0.000-0.000) ✗ | 0.000 (0.000-0.000) ✗ | 295 |
| gap.recall | >= 0.90 | 0.000 (0.000-0.434) W ✗ | 0.000 (0.000-0.434) W ✗ | 5 |
| gap.precision |  | n/a (n/a-n/a) W | n/a (n/a-n/a) W | 0 |
| pre_existing.recall | >= 0.85 | 0.000 (0.000-0.490) W ✗ | 0.000 (0.000-0.490) W ✗ | 4 |
| pre_existing.precision |  | n/a (n/a-n/a) W | n/a (n/a-n/a) W | 0 |
| contradiction.recall |  | 0.000 (0.000-0.434) W | 0.000 (0.000-0.434) W | 5 |
| contradiction.precision |  | n/a (n/a-n/a) W | n/a (n/a-n/a) W | 0 |
| provider.accuracy | >= 0.90 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| citation.validity | >= 0.98 | n/a (n/a-n/a) ✗ | n/a (n/a-n/a) ✗ | 0 |
| entries.dropped_share |  | n/a (n/a-n/a) | n/a (n/a-n/a) | 0 |
| specials: median abs error | $0.00 | $5656.27 ✗ | $5656.27 ✗ | 10 |
| specials: mean / max abs error | | $5735.06 / $7722.30 | $5735.06 / $7722.30 | 10 |
| specials: cases exact to the cent | | 0/10 (0.000-0.278) W | 0/10 (0.000-0.278) W | 10 |

By delivery format (recall / precision; citation validity):

| Format | Config | encounter | diagnosis | procedure | bill_line | citations |
|---|---|---|---|---|---|---|
| text | rules | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
| text | rules+llm | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
| pdf | rules | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
| pdf | rules+llm | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
| scan | rules | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
| scan | rules+llm | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | 0.000 / n/a | n/a (0/0) |
