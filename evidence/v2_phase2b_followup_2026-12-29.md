# V2 Phase 2B — founder-review follow-up (2026-12-29)

Closes the gaps the founder listed against the first Phase 2B hand-off. All numbers below were
measured on this device after the changes; the earlier Phase 2B file stays as written.

## Priority 1 — interactive pipeline

- **Mechanisms themselves are selectable.** `MechanismStage` now renders five transparent hit
  areas (`.fl-hit`, one per mechanism, positioned from the same projection as the labels) beside
  the existing label buttons; keyboard focusable with `aria-label="Inspect <Stage>"` and
  `aria-pressed`. The lab also has a five-button stage selector row that works at every width
  (the mobile layout previously had no stage control).
- **Record path is honest per stage.** The verdict for Analyse and Deliver is now `untracked`
  (was `aggregate`) and the copy states it: "The engine does not track individual records at
  Analyse — it holds only the aggregate count (N records aggregated through step X). No
  per-record state exists to show here." Accepted rows pass Collect, Store and Clean and are
  marked untracked downstream; rejected rows stop at Clean with the engine's reason.
- **Timeline scrubbing and speed.** A range input (`aria-label="Scrub through the run, step N of
  M"`, `aria-valuetext` with the step title) jumps to any step, keyboard-operable as a native
  range control; speed buttons 0.5× / 1× / 2× change the playback interval (`STEP_MS / speed`)
  and survive a scenario change.
- **Queue, rejection and recovery visuals.** The reconciliation table rows now carry a bar
  proportional to the stage's count (a shared scale across the five stages), so accumulation and
  drain are visible; the stage state chips and the mechanism uniforms carry degraded/failed/
  recovered; counters reconcile with the engine at every step (see the 29-step sweep below).

## Priority 2 — Lumen at every stage

`labLumenAnswers` (pure, in `lens/lab-model.ts`) answers the four questions for the focused
stage on every step of every scenario, from engine data only:

- **What happened** — the stage's state, the step, the metric and its delta against the previous
  step (computed from engine counts).
- **Why it happened** — the engine's `notes.why` verbatim (a selected record uses its engine
  reason instead).
- **What is affected** — the stage's own `dependency` sentence plus the step's `affected` and
  `othersWorking` notes.
- **What to do next** — the engine's `notes.recovery` verbatim; for a rejected record it points
  at the reason without relaxing validation.

**Contextual navigation** (buttons under the reading): *Open the quarantined/duplicate record*
(selects the first rejected record of the step and focuses the record panel — only offered when
one exists), *Check the reconciliation* (focuses the reconciliation panel), *Read the metric
scope*, and *Jump to the recovered step* (only on a source-failure step before the run has
recovered). No target is offered that does not exist for the current step.

## Priority 3 — experience

- Loading skeleton, route entrance and reduced-motion handling unchanged; the lab keeps its run
  through renderer failure (context loss switches to Canvas 2D with scenario, step, stage and
  Pebble state intact).
- Every control has hover/active/focus feedback; tap targets ≥ 44 px at 390 (57 controls
  measured); mobile gestures: swipe left/right on the stage steps the run (and swipes back).
- Both themes, desktop/tablet/mobile verified; axe 0 and painted contrast 0 in both themes.

## Priority 4 — verification

```
cd frontend
npx tsc --noEmit                 # clean
npm run build                    # Lab chunk 21.89 kB / 6.46 kB gzip; Lab CSS 12.19 kB / 2.39 kB gzip
npm test                         # 222/222 (19 lab-model tests, 1 lab route test + 202 prior)
node scripts/phase2b-harness.mjs # 110/110
node scripts/phase2a-harness.mjs # 81/81 (unchanged after the shared-renderer change)
node scripts/phase2b-record.mjs  # 50 s recording
```

New checks in the harness (110 total, was 86):

- mechanism hit area selects the stage; five stage-selector buttons present and pressed state;
- timeline slider scrubs to step 6; 2× speed advances sooner; 0.5× is remembered;
- Lumen's four answers non-empty and change when the stage changes; navigation opens the
  rejected record, focuses the reconciliation panel, and jumps to the recovered step;
- **every scenario (normal, backlog, quarantine, source-failure) under both renderers**:
  `?nogl=1` (Canvas 2D) and `?flumeForceGl=1` (WebGL under SwiftShader) — backend ready, identity
  holds, records explain;
- WebGL context loss on the lab → Canvas 2D with scenario, step, stage and Pebble preserved, and
  the run stays interactive afterwards;
- mobile swipe forward and back.

Lighthouse mobile on the landing after the shared-renderer change: **99** (a11y 100,
best-practices 100, SEO 100, FCP/LCP 1.7 s, TBT 10 ms, CLS 0.001).

## Artefacts refreshed

- `renders/v2-phase2b/results.json` (110 checks), `renders/v2-phase2b/shots/` (15 PNGs: both
  renderers, context loss, Lumen panel, record explanations, three layouts × both themes),
  `renders/v2-phase2b/interaction.mp4` (50 s) and `interaction-marks.json`.
- `evidence/v2_phase2_perf_before_after_2026-12-29.md` — the before/after table the founder
  asked for (Lighthouse score/LCP/TBT/CLS/FCP/bytes, bundle, memory).

## Known limits and unresolved items

- Per-record tracing still stops at Clean by design — the engine does not model individual
  records downstream; the view now says "Not tracked" and gives the aggregate instead.
- The forced-WebGL checks run under SwiftShader software GL at a reduced pixel budget (no
  hardware WebGL on this device); the Canvas 2D fallback is what this device normally renders.
- The stage renderer's hit areas are disabled in the mobile layout (one mechanism is drawn at a
  time there); stage selection on mobile is through the five-button stage selector row.
- Lighthouse variance on this laptop is host-CPU bound; see
  `evidence/v2_phase2b_perf_2026-12-29.md`.
