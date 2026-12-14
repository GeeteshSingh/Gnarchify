# Architecture feasibility checker — evidence (2026-12-14)

Thread GNAR-36, branch `GNAR-36-checker`. Host `opstree-Latitude-3410`, Node 22.23.1,
Chrome 154.0.8037.57 via CDP 9511, Vite 7.3.8 on `127.0.0.1:5201` (5199 was held by another
worktree), no backend reachable. Everything below was run in this worktree.

## What shipped

A deterministic engineering checker inside the Playground at `#playground/architecture`
(reachable from the playground tabs). It is a backend-free static page: a form of design
inputs, four loadable starter architectures, and a rule engine defined in
`frontend/src/playground/architecture-rules.v1.json`. Rules live in JSON; the evaluator
(`frontend/src/playground/checker.ts`) is pure and shared by the UI and the tests. Findings
are error / warning / recommendation / passed / insufficient information / not applicable;
each expands to show why it did or did not trigger and the values it used. The page states
plainly that it is a conceptual check, not a deployment plan and not a guarantee, and shows
no score.

## Commands and results

- `cd frontend && npm test` — **112/112 pass**, including 16 new architecture tests and 2 new
  routing tests. `evidence/architecture_checker_2026-12-14/unit_tests_2026-12-14.log`
- `cd frontend && npm run build` (tsc --noEmit + vite build) — exit 0.
  `evidence/architecture_checker_2026-12-14/build_2026-12-14.log`
- `node scripts/architecture-harness.mjs` — exit 0. Full transcript:
  `evidence/architecture_checker_2026-12-14/architecture-harness.json`
- `node scripts/architecture.test.mjs` — 16/16 (subset of the npm test run above).

## Rule inventory

All rules are data in `architecture-rules.v1.json` (version `v1`, 10 rules). Severity is the
finding level when the relationship fails.

| ID | Severity | Relationship checked (applies → fires when) |
|---|---|---|
| ARCH-001 | error | continuous workload (streaming/micro-batch) with a processing engine → checkpointing off |
| ARCH-002 | warning | event-time semantics → no late-event policy (`none`) |
| ARCH-003 | error | Kafka buffering → retained bytes (rate×size×retention) exceed broker capacity |
| ARCH-004 | warning | Kafka buffering → retained/capacity ratio above 0.75 (and ≤ 1) |
| ARCH-005 | warning | deduplication on with an engine → no deterministic identity strategy |
| ARCH-006 | error | exactly-once claimed → processing not proven idempotent or sink not transactional |
| ARCH-007 | warning | bounded batch → Kafka used as the buffer |
| ARCH-008 | recommendation | Spark engine → volume/rate below the justification threshold (~5 MB/s or 2,000 ev/s) |
| ARCH-009 | error | in-memory buffering → event rate at or above 500/s |
| ARCH-010 | warning | volatile source (push/poll/CDC) → schema validation off |

## Rule-by-rule tests (positive / negative / ambiguous / not applicable)

Every rule has all four cases asserted in `frontend/scripts/architecture.test.mjs`.

| Rule | Positive → | Negative → | Ambiguous → | Not applicable → |
|---|---|---|---|---|
| ARCH-001 | streaming+python, checkpoint off → error | checkpoint on → passed | checkpoint unspecified → insufficient | bounded batch → NA |
| ARCH-002 | event_time + policy none → warning | event_time + side_output → passed | policy unspecified → insufficient | processing_time → NA |
| ARCH-003 | 1,000 ev/s ×1,000 B×100 d vs 100 GB → error | 10×100×1 d vs 1000 GB → passed | retention unspecified → insufficient | file buffer → NA |
| ARCH-004 | 86.4 GB of 100 GB (86%) → warning | 35% → passed | capacity unspecified → insufficient | no Kafka → NA |
| ARCH-005 | dedup on, identity none → warning | identity deterministic_key → passed | identity unspecified → insufficient | dedup off → NA |
| ARCH-006 | exactly_once, idempotent false → error | both evidence true → passed | evidence unspecified → insufficient | at_least_once → NA |
| ARCH-007 | bounded_batch + Kafka → warning | bounded_batch + file → passed | workload unspecified → insufficient | streaming → NA |
| ARCH-008 | Spark at 10 ev/s → recommendation | Spark at 3,000 ev/s → passed | rate/size unknown → insufficient | python engine → NA |
| ARCH-009 | in-memory at 1,000 ev/s → error | in-memory at 10 ev/s → passed | rate unknown → insufficient | Kafka → NA |
| ARCH-010 | push feed + validation off → warning | validation on → passed | validation unspecified → insufficient | static file → NA |

Additional tests assert document shape (10 unique rules with every required field), derived
arithmetic (bytes/s, bytes/day, retained ratio, `sparkJustified`), `formatBytes`, that counts
sum to the rule count, that the Kafka+Spark starter is clean (0 errors, 0 warnings, ≥6 passed)
and the in-memory starter fails (≥2 errors), and that findings record the values they used.

## Journey B harness transcript (assertions all passing)

| Step | Action | Observed |
|---|---|---|
| 1 | Load `#playground/architecture` | h1 "Check a design against published engineering guidance." |
| 2 | Click starter "Kafka and Spark" | Error 0 · Warning 0 · Passed 8 · Not applicable 2; ARCH-001 passed |
| 3 | Change Workload → bounded batch, Validate | ARCH-007 status = warning |
| 4 | Expand ARCH-007 | Body shown with "Recommended correction" and values-used table |
| 5 | Change Buffering → file, Validate | ARCH-007 status = passed (result updated) |
| 6 | Focus a finding summary, press Enter (or Space) | Details expands |
| 7 | Click starter "in-memory buffering" | Error 2 · Warning 3 · Passed 0 · Not applicable 5 |
| 8 | 390 px width | No horizontal overflow |
| 9 | axe (wcag2a/aa, 21a/aa, 22aa) | 0 violations at 1440 and 390, light and dark |
| 10 | Painted-surface contrast | 0 failures at 1440 and 390, light and dark (377 text nodes measured each run) |
| 11 | Network | 0 `/api/` requests |

## Screenshots (light and dark, 1440 and 390)

`evidence/architecture_checker_2026-12-14/`:
`arch-passing-light-1440.png`, `arch-passing-findings-light-1440.png`,
`arch-modified-warning-light-1440.png`, `arch-modified-warning-open-light-1440.png`,
`arch-failing-light-1440.png`, `arch-failing-findings-light-1440.png`,
`arch-failing-dark-1440.png`, `arch-failing-findings-dark-1440.png`,
`arch-failing-light-390.png`, `arch-failing-dark-390.png`.

## Deliberately not checked

- This is a conceptual check, not a deployment plan or a production-readiness guarantee; no
  score is computed or shown.
- Rules cannot see code, configuration, the real source contract, or measured hardware limits.
- Not covered: security, cost, multi-region failover, backpressure tuning, and sink
  write-amplification.
- Resource estimates are only produced where inputs make them computable, and the arithmetic
  is shown; no model is fitted or predicted.
- No live Wikimedia/USGS feed was exercised for this page; it is intentionally backend-free.
