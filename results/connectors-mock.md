# Fault suite: MOCK case system

Run 2026-12-30T20:49:28.410Z at commit `a5e4564`. Faults, including rate limits, are injected by a local proxy.

| Scenario | Retries | Items | Writes sent | Faults | Duplicate records | Duplicate files | Missing | Target |
|---|---|---|---|---|---|---|---|---|
| Dropped responses | blind | 40 | 59 | 19 | 19 | 19 | 0 | none |
| Rate limits | blind | 40 | 80 | 40 | 0 | 0 | 0 | none |
| Sender killed 15 times | blind | 40 | 55 | 15 | 10 | 4 | 0 | none |
| Dropped responses | idempotent | 40 | 59 | 19 | 0 | 0 | 0 | 0 ✓ |
| Rate limits | idempotent | 40 | 80 | 40 | 0 | 0 | 0 | 0 ✓ |
| Sender killed 15 times | idempotent | 40 | 55 | 15 | 0 | 0 | 0 | 0 ✓ |

- Same key sent twice at once, 5 pairs: 0 duplicates, 0 missing.
- Key reused with different content: refused, first record unchanged.
- Pre-registered targets: all met.
