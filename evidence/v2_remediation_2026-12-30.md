# V2 release remediation — findings, fixes and before/after evidence (2026-12-30)

Branch `GNAR-83-v2-remediation` from `main` (`b7b22ce`), code commit `bf4be49`. No merge, no
deploy, no V3. Everything below was run on this device in `~/.capy/work/wt-GNAR-83-r2`.

## How the before/after is proved

`frontend/scripts/remediation-probe.mjs` drives one headless Chrome and reads rendered DOM. The
**same script** ran twice — once against the public build that carries the defects, once against
the candidate `dist/`:

```
node frontend/scripts/remediation-probe.mjs --base https://livelens.pages.dev --out /tmp/probe-public.json
node frontend/scripts/remediation-probe.mjs --base http://127.0.0.1:8462 --out /tmp/probe-candidate.json
```

Both outputs are stored verbatim: `evidence/remediation_probe_public_2026-12-30.json` and
`evidence/remediation_probe_candidate_2026-12-30.json`.

| Probe | Public build (before) | Candidate (after) |
|---|---|---|
| Landing primary CTA | `Open the workspace` is primary | `Walk the pipeline` is primary, workspace CTA reads `Open the workspace (needs a local runtime)` |
| Landing hero height at 1440×900 | 757 px | 666 px |
| Lab step 1 (normal, 12 arrivals, 0 accepted) | all 12 rows read **ACCEPTED** while the reconciliation says `0 accepted` | **0** rows read accepted; rows read `ARRIVED AT COLLECT · NOT STORED YET` |
| Lab Lumen | `happened / why / affected / next`, bubble repeats the whole sentence | `cause / impact / evidence / next action`, bubble is the title only |
| Lab first viewport (1440×900) | transport controls at y=350, no stage summary | transport at y=188, stage summary at y=775; `data-consistent="true"` |
| Lab final frame | button label `Play` | button label `Replay` |
| Architecture checker, bounded batch 5,000/s × 60 s × 512 B, 30-day retention | `Projected daily volume 221 GB/day`, `Retained volume 6.64 TB`, no schedule input | `Volume per execution 153.6 MB` (`153,600,000 bytes`), `Executions per day not computable`, `Retained volume (one execution) 153.6 MB`; execution/duty-cycle inputs present |
| `#architecture` | falls back to the landing page (`data-route="landing"`) | Flume-shelled checker, `data-route="architecture"`, one `h1` |
| Onboarding step 4 start button | `Start ingestion`, no counts | `Preview start`, counts `validated 6 · accepted 6 · rejected 0 · previewed 0` with scope `… preview only, nothing ingested` |
| `#ws?view=runs` chip | `NO READING` (shared with a runtime failure state) | `RECORDED ARTIFACT · NOT LIVE`, `data-runtime-state="recorded"`, no runtime banner |

## A. Data correctness

**A1 — one authoritative scenario snapshot.** `frontend/src/lens/lab-model.ts` gained
`labSnapshot(state)`: scenario id, step, requested stage, cumulative stage counters, per-step
arrivals and outcomes, pending, quarantined, stage health and dependency, the stage-table rows,
the record list (with current state), the reconciliation identity and Lumen's answers, all read
from the same `PlaygroundStep`. `Lab.tsx` renders from that object only — no element derives a
second reading from a different step, and the reducer clears the selected record on every step
or scenario change, so no asynchronous frame can mix two steps. `labConsistency(snapshot)`
re-checks the five surfaces and returns every disagreement; the screen exposes the result as
`data-consistent` and a `ws-model`-style unit suite fails the build if any step of any scenario
disagrees.

**Record state vs fixture outcome.** Records carry an `arrivalIndex` (engine change in
`scenarios.ts`, additive). `recordStateAt(step, record)` derives the current state from the
step's own counters — validated (`clean + quarantined`) reaches the record in arrival order,
then `store` — so a record reads `arrived` (only collected), `pending` (stored raw, waiting at
Clean), or its decided outcome. The fixture's eventual outcome is kept and shown as
"fixture outcome … (not decided yet)" so nothing is hidden and nothing is invented. Records
that cross the boundary at a step appear under "Validated at this step"; rejected rows stay
listed under "Quarantined in this run so far"; downstream of Clean the path still says "not
tracked" rather than drawing lineage the engine does not hold. Fixture values were not changed.

**A2 — reconciliation contracts.** `evidence/v2_ledger_contracts_2026-12-30.md` documents the
accounting boundary of every counter on the lab and the workspace. `frontend/scripts/lab-snapshot.test.mjs`
(10 tests, wired into `npm test`) walks every scenario, every step and every stage:

- the identity `received = accepted + quarantined + pending` holds at every step, with
  `validated = accepted + quarantined` and `accepted = clean count`;
- the record list sums to the records it lists and every arrival of the step is listed;
- a record crossing the boundary is decided there and never before; the decided count never
  exceeds the validated total;
- forward stepping, backward stepping, clamping at both ends, reset, replay, scrubbing to any
  step, every playback speed, and rapid scenario switching all land on a snapshot identical to
  the direct one (`assert.deepEqual(labSnapshot(reducerState), labSnapshot(stateAt(...)))`);
- a selected record is never paired with another step's data;
- records are counted as record occurrences (arrival order), not merged by event id.

`frontend/scripts/lab-state.test.mjs` keeps every earlier assertion (adapted only where the
contract changed) and adds "a record that has not reached validation never reads accepted, even
when its fixture will be".

**A3 — architecture checker.** `frontend/src/playground/checker.ts` now separates the two
workloads. Bounded batches compute `bytesPerExecution` (from total events × size, or rate ×
duration × size), throughput *during an execution*, `executionsPerDay` (entered, or duty cycle ×
86,400 ÷ duration), and only then daily and retained volume (`per execution × executions per day
× retention days`). With no schedule the retained figure is the single execution and says so.
Continuous streams keep their own daily arithmetic and never show an execution figure. Each
estimate names the replica assumption (×1), that compression and encoding overhead are ignored,
and the decimal unit base. The UI adds the two bounded-only inputs. Rules and the engine
contract are unchanged; the earlier validation rules (invalid input rejected, never clamped) are
preserved.

Regression pinned in `frontend/scripts/architecture.test.mjs`:
`5,000 events/s × 60 s × 512 B = 153,600,000 bytes = 153.6 MB per execution`; one execution
retained 30 days is `153.6 MB`, not `4.6 GB`; `executionsPerDay: 4` gives `614.4 MB/day` and
`18.43 GB` retained; `dutyCyclePercent: 10` with a 60 s batch gives `144.00 / day`.

**A4 — runtime and recorded states.** `frontend/src/lens/ws-model.ts` defines six states with
their own words and banners: `not-configured`, `unreachable-no-reading`,
`unreachable-stale-reading`, `connected`, `simulated`, `recorded`, plus `runtimeStateFor(...)`.
The workspace keeps the last successful projection read so an unreachable runtime shows the
stale reading with an explicit banner instead of blanking or reading zero. `#ws?view=runs` is
always `recorded`, calls no runtime, and shows no runtime banner. Tests in `ws-model.test.mjs`.

## B. Shared shell

- `#architecture` is a new Flume screen; the header links to it; `#playground/architecture`
  keeps resolving as a deep link (V1 parity), and `#playground` is not linked from any Flume
  surface.
- The header carries Architecture · Lab · Onboarding · Workspace · Recorded runs.
- A route-change skeleton (`ShellSkeleton` in `main.tsx`) keeps the navigation mounted while a
  route's code chunk loads, instead of blanking the page.
- `#ws?view=runs` is the Recorded Runs screen inside the same shell.

## C. Interaction and usability

- Landing: **Walk the pipeline** is the primary CTA in React and in the static first-paint
  shell; the workspace CTA is labelled with the local-runtime requirement. Hero height at
  1440×900 drops from 757 px to 666 px.
- Lab: the head is compact; scenario chips, playback, the timeline and a one-line selected-stage
  summary sit in the first viewport (transport at y=188, summary at y=775 at 1440×900).
- Playback stops at the final frame and the primary control reads **Replay**.
- Onboarding: **Preview start** replaces "Start ingestion"; validated / accepted / rejected /
  previewed counts appear with their scope; review and start copy is tailored to the selected
  source (`KIND_START`, `KIND_REJECT`), covered by `onboarding.test.mjs`.
- Lumen: cause, impact, evidence, next action; the bubble no longer repeats the answer.
- Architecture: non-applicable findings collapse into a `<details>` group; published references
  and lab evidence paths link to the files they name.

## Verification run on `bf4be49`

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm test` | **251 / 251** (231 + 10 `lab-snapshot` + 10 new model cases) |
| Typecheck + build | `npm run build` | clean; Lab chunk 28.61 kB / 8.50 kB gzip, ArchitectureChecker 50.37 kB / 14.35 kB gzip |
| Landing harness | `phase2a-harness.mjs` | **81 / 81** |
| Lab harness | `phase2b-harness.mjs` | **110 / 110** |
| Workspace harness | `phase2c-harness.mjs` | **39 / 39** |
| Integrated harness | `phase2d-harness.mjs` (now including `#architecture` at 3 breakpoints × 2 themes with axe) | **101 / 101** |
| V1 release gate | `gate-release.sh` (`~/.capy/work/gnar83-gate-r1`) | **PASSED 5/5** |
| Lighthouse mobile (gzip server) | `/` 95 perf · 100 a11y · CLS 0 · `#lab` 97 · 100 · 0 · `#architecture` 98 · 100 · 0.006 | `renders/v2-remediation/lighthouse/rc-{home,lab,arch}.json` |
| Probe before/after | `remediation-probe.mjs` | table above; JSON in `evidence/` |

Harness edits this round follow intentional changes only: 2B now reads the structured Lumen
fields and advances to the step where accepted rows exist; 2D adds the `#architecture` surface.
No assertion was removed or loosened.

## Remaining limitations (stated, not hidden)

- Theme and renderer switching are verified by the browser harnesses (2B covers Canvas 2D,
  forced WebGL, context loss and resize; 2D covers both themes at three breakpoints), not by the
  pure model tests.
- The lab's `#playground` walkthrough still resolves as a V1 deep link for parity; nothing in
  the Flume shell links to it.
- The architecture checker's estimates assume a single replica and no compression; both are
  stated on every estimate rather than modelled as inputs.
- Lighthouse performance numbers move by a few points with host load on this laptop; the three
  JSON files are one quiet run each on the gzip server.
