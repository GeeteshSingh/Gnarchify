# Playground counter semantics — pending vs quarantined (GNAR-46, 2026-12-15)

Host `opstree-Latitude-3410`, Linux x86_64, Chrome driven over CDP 9571, Vite 7.3.8 serving the
production bundle (`vite preview`) at `127.0.0.1:5271`. Branch `GNAR-46-counters` off `main` 6df427a.
No backend; public routes only.

## What changed

The playground reported validation as `received = accepted + quarantined` where `quarantined` was
just `stored − accepted`. That counted every stored-but-not-yet-validated record as quarantined. At
normal processing step 3 it showed 45 collected / 30 stored / 12 accepted and reconciled as
`30 received = 12 accepted + 18 quarantined` — but those 18 have not reached Clean; they are
**pending**, not quarantined.

The reconciliation now models the three-term identity per step:
`received = accepted + quarantined + pending`, where `received` is what reached validation (stored),
`accepted` is what validation kept, `quarantined` is what validation rejected, and `pending` is
still waiting at Clean. A record is quarantined only once validation actually rejects it; before
validation runs the block shows `0 accepted + 0 quarantined + N pending` and states the pending
reason ("stored and waiting at Clean"). `quarantined` is authored per step in the engine and never
derived from a difference.

## Corrected identity at normal step 3

Engine output (`buildScenario('normal')[2].reconciliation`): `received 30, accepted 12, quarantined 0, pending 18`.

On-screen sentence:

> Counters reconcile: **30 received = 12 accepted + 0 quarantined + 18 pending**. The 18 pending records are stored but not yet validated, waiting at Clean; they are not quarantined until validation rejects them.

## Full step table — every step of all four scenarios

Generated from `frontend/src/playground/scenarios.ts` (`buildScenario`). Every row satisfies
`received = accepted + quarantined + pending`.

### normal

| step | title | received | accepted | quarantined | pending | identity |
|---:|---|---:|---:|---:|---:|---|
| 1 | First frames arrive | 0 | 0 | 0 | 0 | holds |
| 2 | Broker accepts the first records | 12 | 0 | 0 | 12 | holds |
| 3 | Silver validates and deduplicates | 30 | 12 | 0 | 18 | holds |
| 4 | Gold windows close | 45 | 30 | 0 | 15 | holds |
| 5 | API serves the first windows | 66 | 45 | 0 | 21 | holds |
| 6 | Steady state | 82 | 66 | 0 | 16 | holds |
| 7 | Steady state continues | 101 | 82 | 0 | 19 | holds |

### source-failure

| step | title | received | accepted | quarantined | pending | identity |
|---:|---|---:|---:|---:|---:|---|
| 1 | First poll returns | 0 | 0 | 0 | 0 | holds |
| 2 | Second poll returns | 8 | 0 | 0 | 8 | holds |
| 3 | Pipeline is current | 17 | 8 | 0 | 9 | holds |
| 4 | The poll times out | 24 | 17 | 0 | 7 | holds |
| 5 | Retry is still failing | 24 | 17 | 0 | 7 | holds |
| 6 | The source answers again | 35 | 28 | 0 | 7 | holds |
| 7 | Catch-up finishes | 47 | 40 | 0 | 7 | holds |
| 8 | Fully recovered | 57 | 52 | 0 | 5 | holds |

### quarantine

| step | title | received | accepted | quarantined | pending | identity |
|---:|---|---:|---:|---:|---:|---|
| 1 | A batch of 20 rows lands | 0 | 0 | 0 | 0 | holds |
| 2 | Silver quarantines six rows | 20 | 14 | 6 | 0 | holds |
| 3 | A second batch arrives | 38 | 14 | 6 | 18 | holds |
| 4 | Quarantine reviewed and drained | 38 | 29 | 9 | 0 | holds |
| 5 | Third batch is clean | 54 | 45 | 9 | 0 | holds |
| 6 | Steady state | 54 | 45 | 9 | 0 | holds |

### backlog

| step | title | received | accepted | quarantined | pending | identity |
|---:|---|---:|---:|---:|---:|---|
| 1 | A quiet start | 0 | 0 | 0 | 0 | holds |
| 2 | Arrival rate doubles | 6 | 0 | 0 | 6 | holds |
| 3 | Backlog grows | 46 | 6 | 0 | 40 | holds |
| 4 | Broker queue is deep | 101 | 46 | 0 | 55 | holds |
| 5 | Source pauses, drain begins | 149 | 101 | 0 | 48 | holds |
| 6 | Store catches up | 149 | 149 | 0 | 0 | holds |
| 7 | Analysis works through the queue | 149 | 149 | 0 | 0 | holds |
| 8 | Deliver is current again | 149 | 149 | 0 | 0 | holds |

## Regression assertions (`frontend/scripts/playground.test.mjs`, 13/13 pass)

For every scenario and every step:
- `received === counts.store`, `accepted === counts.clean`, `validated === accepted + quarantined`;
- `received === accepted + quarantined + pending`; `pending >= 0`;
- `quarantined <= received` (never exceeds records that reached validation) and `quarantined <= validated`;
- `processed === (validated > 0)`; before validation runs `quarantined === 0`;
- every stage counter and every `received/accepted/quarantined/validated` field is monotonic non-decreasing;
- `quarantined` only rises at a step where `validated` rose (validation ran that step);
- dedicated test: normal step 3 is exactly `{30, 12, 0, 18}` and `30 = 12 + 0 + 18`;
- dedicated test: quarantine scenario ends at `54 received = 45 accepted + 9 quarantined + 0 pending`.

The quarantine scenario's authored reject totals were also corrected so the identity is exact:
six rejected in the first batch, three in the second, nine cumulative, 45 accepted at the end
(previously the counts left the numbers mutually inconsistent: clean overshot store minus rejects).

## Browser results (`playground-harness.mjs`, exit 0)

- Four scenarios walked end to end (7, 8, 6 and 8 steps); final states all Working.
- Route identity kept: `#playground` shows the scenario playback; the architecture checker keeps
  its own tab; `scripts/routes.test.mjs` passes in the full suite.
- Source failure: one direct red stage, amber dependants, never all-red, recovery to green.
- Quarantine: Clean amber, synthetic rows with reason codes, recorded rows with provenance.
- Backlog: collect−deliver gap exceeds 100 before draining to zero.
- Keyboard, reduced motion, SIMULATION chips, zero non-local requests
  (`uniqueRequestHosts = ["127.0.0.1:5271"]`).
- axe 0 violations and painted-surface contrast 0 failures in light and dark at 1440×900 and
  390×844; no horizontal overflow. Transcript: `playground-harness-transcript.json`.

## Commands actually run

```
cd frontend
npx tsc --noEmit                                             # exit 0
npm run build                                                # exit 0, 76 modules
npm test                                                     # exit 0, 149/149 (npm_test_all.log)
node --experimental-strip-types --test scripts/playground.test.mjs   # exit 0, 13/13 (unit.log)
LIVELENS_FRONTEND_PORT=5271 CHROME_DEVTOOLS=9571 SCREENSHOT_DIR=<this dir> \
  node scripts/playground-harness.mjs                        # exit 0 (harness.log)
```

Captures in this directory: per-step screenshots for all four scenarios (`*-step-*-light-1440.png`)
and full-page scenario/theme/viewport captures refreshed from the corrected build.

## Limits

The engine is a hand-authored model, not an executed pipeline. `pending` is an authored depth, not a
measured queue; no claim is made about real Kafka delivery. The four scenarios are the complete set.
