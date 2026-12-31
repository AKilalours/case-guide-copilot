# Connector plan (PR D), written before any fault run

## What is being tested
Writes to a case system must land exactly once, even when a response is lost or the sender is killed.
Every adapter runs the same suite in `packages/connectors/src/fault-suite.ts`.

| Adapter | Target system | Label |
|---|---|---|
| `mock` | A small server in this repo | **MOCK**, stands in for other case systems |
| `salesforce` | A free Salesforce Developer Edition org | **Salesforce test org** |
| `salesforce` | A local stand-in with the few REST calls the adapter uses | **Local stand-in**, for CI only, not evidence about Salesforce |

The custom objects are shaped like a personal-injury case system. They are not any company's product.

## Scenarios
Each scenario writes 40 items (20 documents with a file, 20 notes), once with blind retries and once with
idempotency keys. Both modes use the same retry policy and the same faults.

1. **Dropped responses:** on every third request, the target does the work and the reply is thrown away.
2. **Rate limits:** two of every four requests are refused before reaching the target.
3. **Sender killed 15 times:** `SIGKILL` on every second write, rotating between before the write is sent,
   after it is stored but before the reply, and right after the reply. The sender restarts from its journal.
4. **Same key twice at once** (idempotent only): five pairs of identical writes sent in parallel.
5. **Key reused with different content** (idempotent only): must be refused and leave the first record alone.

Faults are injected by a local proxy between the adapter and the target. The rate limits are therefore
simulated, on the real org too.

## Counting
Counts are read back from the target after each scenario, directly and not through the proxy. Every item has
a source reference that both modes write.

- **Duplicates:** records beyond the first for an item, plus files beyond the first for a document.
- **Missing:** items with no record, plus documents with no file.

## Targets
| Metric | Idempotent | Blind |
|---|---|---|
| Duplicates, every scenario | **0** | reported, no target |
| Missing, every scenario | **0** | reported, no target |
| Kills delivered in scenario 3 | 15 | 15 |

Blind retries are expected to duplicate under scenarios 1 and 3, and not under 2, where a refused request never
reaches the target. A result that differs from this is reported as it is.
