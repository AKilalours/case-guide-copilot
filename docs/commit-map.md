# Old and new commit IDs

On Dec 30, 2026 this repository was deleted and recreated with a cleaned history. Tool attribution lines were removed from
commit messages, and author and committer names were made consistent. A commit ID depends on its message, names and
parents, so every ID changed.

- **Unchanged for every commit:** the files, the author date, the commit date and the order.
- **Updated to the new IDs:** citations in commit messages, docs, result files and run logs. No score or other result value changed.
- **At the two tags,** files still show the old IDs, because changing them would change the tagged commits.
- Commits were signed again, because the old signatures covered the old text.

## Commits that scored results cite

| Old ID | New ID | What it is |
|---|---|---|
| `4e479f4` | `6eed160` | code freeze for the unseen-layout evaluation, tag `layouts-freeze` |
| `37ca048` | `3bca605` | dev regression check before the seed was given |
| `58f448b` | `a97f44d` | scored unseen-layout run, tag `layouts-scored` |
| `cff66c6` | `143e327` | scored held-out run |
| `cdaafb7` | `7796027` | scored stress run |

## Every commit

| Old ID | New ID | Date | Commit |
|---|---|---|---|
| `55a605e1d503` | `907445c73ffb` | 2026-12-24 | Initial commit |
| `8a73841fb8b0` | `53e5988f47d1` | 2026-12-24 | PR A: sample case generator and ground truth |
| `fa047832a83b` | `aaf62805718c` | 2026-12-24 | Merge pull request #1 from AKilalours/pr-a/sample-case-generator |
| `cff66c6ce915` | `143e3273ee21` | 2026-12-26 | PR B: extraction pipeline, cited chronology and eval (code frozen) |
| `e2c93947ee72` | `7a7f6c08650b` | 2026-12-26 | PR B: held-out results (scored once at 143e327) |
| `d1f8aa25c302` | `34f267e285a2` | 2026-12-26 | PR B: extraction pipeline, cited chronology and eval (code frozen) |
| `61ee2000ba8a` | `e729c637da2f` | 2026-12-26 | PR B: held-out results (scored once at 143e327) |
| `efd9062fe476` | `5908714c645d` | 2026-12-26 | README: held-out result as the headline, next to dev |
| `cdaafb799fe6` | `7796027ff74f` | 2026-12-26 | PR B2: stress set with two unseen layouts and fax noise (scoring code frozen) |
| `04e65e910cbd` | `bf52263332be` | 2026-12-26 | PR B2: stress results (scored once at 7796027) and ICD-10-CM check |
| `4e428ca7fa6a` | `031c8d1ad4aa` | 2026-12-26 | PR B2: stress set with two unseen layouts and fax noise (scoring code frozen) |
| `49c0214619c8` | `ecd0edf6e6ef` | 2026-12-26 | PR B2: stress results (scored once at 7796027) and ICD-10-CM check |
| `94f44f72d79c` | `279c6e442806` | 2026-12-26 | Eval plan for unseen layouts, written before any build work |
| `72080a500e88` | `fa283187e5c9` | 2026-12-26 | Procedural layout generator for the unseen-layout evaluation |
| `4e479f4d6fb4` | `6eed1605d7d2` | 2026-12-27 | Unseen layouts: source profiles, model fallback, evaluation tooling (code freeze) |
| `37ca04819dd6` | `3bca6058fb66` | 2026-12-29 | Unseen layouts: dev regression check at the code freeze, before the seed |
| `1cedc4f40b67` | `ec352b6c1783` | 2026-12-30 | Unseen layouts: evaluation set manifest (seed 739204, given after the freeze) |
| `bcee606acc85` | `46418b7157c7` | 2026-12-30 | Unseen layouts: source profiles for families A-D, onboarded from samples NL-A1..D1 (timed) |
| `58f448babfd1` | `a97f44d0cff5` | 2026-12-30 | Unseen layouts: dev regression check after onboarding (pass) |
| `531537efca31` | `8de77e0459dc` | 2026-12-30 | CI: type check and tests on every push and PR (#6) |
| `2d167dc5fb1b` | `3ecce67deb24` | 2026-12-26 | Eval plan for unseen layouts, written before any build work |
| `7a899e79f0da` | `e8630374586e` | 2026-12-26 | Procedural layout generator for the unseen-layout evaluation |
| `552c57eb1236` | `95431af9e59e` | 2026-12-27 | Unseen layouts: source profiles, model fallback, evaluation tooling (code freeze) |
| `31b9ab0d4903` | `1998c19de4d3` | 2026-12-29 | Unseen layouts: dev regression check at the code freeze, before the seed |
| `39dc7d4e60dd` | `0031a46e4f3f` | 2026-12-30 | Unseen layouts: evaluation set manifest (seed 739204, given after the freeze) |
| `80106744d0b9` | `ff08639528d7` | 2026-12-30 | Unseen layouts: source profiles for families A-D, onboarded from samples NL-A1..D1 (timed) |
| `e9d717b13b01` | `25905a679bc6` | 2026-12-30 | Unseen layouts: dev regression check after onboarding (pass) |
| `345f0e2141b7` | `d6299ad43c7a` | 2026-12-30 | Unseen layouts: scored results (rerun at a97f44d) and record of the interrupted first run |
| `ebb9e32a7eef` | `8838844149db` | 2026-12-30 | README: say what the onboarding timer covered and left out |
| `66de608e176c` | `2ee498f7a576` | 2026-12-30 | README: faxes as the main unsolved limit, and why combined misses pre-existing conditions |
| `eb18bd548a75` | `9585a28cc9b1` | 2026-12-30 | Docs: reference the layouts-scored tag next to the scored commit |
| `10c4fc119d27` | `9a117b83207c` | 2026-12-30 | Connector plan: fault scenarios, counting and targets, before any run |
| `a5e456464ff5` | `44baa1a6bc8f` | 2026-12-30 | Case-system connectors: interface, Salesforce test org and MOCK adapters, shared fault suite |
| `a5bf1ed8cd40` | `e838e80ca526` | 2026-12-30 | Connectors: MOCK fault results, README and Salesforce test org setup guide |
| `67c979aea173` | `48e6ea034574` | 2026-12-30 | Connectors: MOCK fault suite rerun, citing the current commit ID |
| `affa4e060f2e` | `aedaba52408a` | 2026-12-30 | Refuse co-author lines and AI vendor names in commit messages |

## Earlier IDs from the same day

These existed briefly on GitHub before a first cleanup on Dec 30, 2026.

| Old ID | New ID | Date | Commit |
|---|---|---|---|
| `336918a3d0a4` | `8de77e0459dc` | 2026-12-30 | CI: type check and tests on every push and PR (#6) |
| `f5fd294d53b7` | `3ecce67deb24` | 2026-12-26 | Eval plan for unseen layouts, written before any build work |
| `3baa7d5f5faf` | `e8630374586e` | 2026-12-26 | Procedural layout generator for the unseen-layout evaluation |
| `6cd22d85478f` | `95431af9e59e` | 2026-12-27 | Unseen layouts: source profiles, model fallback, evaluation tooling (code freeze) |
| `bfa452ecc74d` | `1998c19de4d3` | 2026-12-29 | Unseen layouts: dev regression check at the code freeze, before the seed |
| `8421af139e42` | `0031a46e4f3f` | 2026-12-30 | Unseen layouts: evaluation set manifest (seed 739204, given after the freeze) |
| `a46280d7285e` | `ff08639528d7` | 2026-12-30 | Unseen layouts: source profiles for families A-D, onboarded from samples NL-A1..D1 (timed) |
| `1b304613ab1a` | `25905a679bc6` | 2026-12-30 | Unseen layouts: dev regression check after onboarding (pass) |
| `a2ea61ac1244` | `d6299ad43c7a` | 2026-12-30 | Unseen layouts: scored results (rerun at a97f44d) and record of the interrupted first run |
| `f24fef5d26c2` | `8838844149db` | 2026-12-30 | README: say what the onboarding timer covered and left out |
| `2fbe45f66d57` | `2ee498f7a576` | 2026-12-30 | README: faxes as the main unsolved limit, and why combined misses pre-existing conditions |
| `0d8438f1d227` | `9585a28cc9b1` | 2026-12-30 | Docs: reference the layouts-scored tag next to the scored commit |
| `e4a255569456` | `9a117b83207c` | 2026-12-30 | Connector plan: fault scenarios, counting and targets, before any run |
| `1aedf6a1431c` | `44baa1a6bc8f` | 2026-12-30 | Case-system connectors: interface, Salesforce test org and MOCK adapters, shared fault suite |
| `61ca5f7aca8c` | `e838e80ca526` | 2026-12-30 | Connectors: MOCK fault results, README and Salesforce test org setup guide |
