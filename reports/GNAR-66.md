# GNAR-66 — Checker entrance, timeout classification, reserved loading space

## Outcome

Three measured deviations from the motion/loading acceptance, each reproduced on the
pre-fix build and fixed at the cause. No redesign, no new dependency, $0.

**Branch** `GNAR-66-motion-fixes` off `e24851e` (`main`, deployed).
**States** 3 files changed for behaviour (`routes.ts`, `replay.ts`, `main.tsx`,
`Home.tsx`, `components.tsx`, `style.css`), plus harness/tests and evidence.

1. **Checker route entrance.** `RouteEntrance` was keyed on the parent screen
   (`playground`), so `#playground → #playground/architecture` started no animation. It
   is now keyed on `routeIdentity(screen, hash)` (`playground/walkthrough` vs
   `playground/architecture`). Both directions start exactly one 180 ms entrance, the
   public header node survives, and the walkthrough element keeps its playback state.
   Before: 0 animations on both checker steps. After: 1 × 180 ms on every step of the
   sequence (landing → playground → checker → playground → landing → home → sources).

2. **Timeout vs integrity.** `failureOf()` mapped the 10 s watchdog `AbortError` to
   `integrity`. A watchdog abort now produces `timeout`; the other three causes keep their
   classification. Exact new wording:
   > **Replay request timed out** — The replay artifacts did not answer within 10 seconds,
   > so nothing was loaded or verified. This is a timeout, not an integrity failure: no
   > file is being reported as altered or from another run. Check that the artifact server
   > is responding, then Retry. No replay data is shown.

   Before: at 10 022 ms the panel said "Integrity verification failed … files may be
   altered or from a different run". After: 9 955 ms, the wording above, and Retry
   recovers the recorded run. All four states are asserted distinct by text.

3. **Layout shift.** Two causes: at <1024 px the one-column `.layout` grid stretched the
   horizontal rail while the content was short (then collapsed, moving `<main>` ~325 px),
   and the loading panel was shorter than the arriving content, so the footer was visible
   in the loading frame. Fix: `align-content: start` on the narrow layout, and a
   `.loading-region` (100vh − 96px) from the first frame around the projection, Home
   workspace-state and replay loading/error panels. The skeleton still waits for the
   150 ms deferral.

   PerformanceObserver `layout-shift`, full navigation per case, `hadRecentInput`
   excluded:

   | Route | Width | Before | After |
   |---|---|---|---|
   | replay | 390 | 0.0000 | 0.0000 |
   | replay | 768 | 0.2783 | 0.0000 |
   | workspace | 390 | 0.0000 | 0.0000 |
   | workspace | 768 | 0.2953 | 0.0000 |
   | workspace | 1363 | 0.0000 | 0.0000 |
   | replay | 1440 | 0.0000 | 0.0000 |

   The acceptance measured replay 0.233 / workspace 0.247 at 390 and 0.257 / 0.279 at 768;
   the local harness reproduced the 768 values (0.278 / 0.295) and 0 at 390 on this host.
   Both baselines are recorded; after the fix every case is 0.0000 and the harness fails
   above 0.02.

### Assertions added
- `frontend/scripts/motion-loading-harness.mjs`: every hash change starts exactly one
  180 ms `route-enter` animation (checker both ways, header stable); the four replay
  failure states are distinguishable and an aborted request never renders the integrity
  wording; CLS ≤ 0.02 on replay/workspace at 390 and 768; live timeout → Retry recovery.
- `frontend/scripts/replay-failure.test.mjs`: 8 unit tests (timeout vs missing vs
  unavailable vs integrity, already-aborted signal, timeout copy has no integrity wording,
  four distinct titles/messages).
- `frontend/scripts/routes.test.mjs`: route identity including the checker.
- `frontend/scripts/gate-release.sh` serves the verified replay artifacts on the preview's
  replay port so the gate measures a genuinely loaded recorded run.

## PR

- [GeeteshSingh/Gnarchify#57](https://github.com/GeeteshSingh/Gnarchify/pull/57)
- Head SHA: `da2cf1fc620c763b07a2bae90601e65f2f2786dd` (functional commit)
- CI run validating that SHA: **49708006909** → `success` (Tests/build/audits,
  RELEASE_GATE, PIPELINE_REPLAY, SPARK_PROFILE all green; GitGuardian clean).
  The `reports/GNAR-66.md` commit that follows is documentation-only and triggers its own
  CI run on the same code.
- Not merged, not deployed.

### Commands actually run
```sh
cd frontend && npm ci && npm run build          # tsc --noEmit + vite build, clean
npm test                                        # 172 pass, 0 fail
npx tsc --noEmit                                # clean
bash scripts/gate-release.sh                    # 8/8 PASS, gate: PASSED
node scripts/motion-loading-harness.mjs         # extended, PASS
node scripts/replay-failure.test.mjs            # 8/8
~/.capy/work/lighthouse/node_modules/.bin/lighthouse …  # mobile 0.81 / a11y 1.00 / CLS 0;
                                                # desktop 1.00 / 1.00 / 0
```

### Evidence
`evidence/motion-fixes/`: `README.md` (commands, numbers, honest limits),
`measure-before_2026-12-16.json`, `measure-after_2026-12-16.json` (layout-shift entries
with their sources), `motion-loading-harness_2026-12-16.json`, `gate_summary_2026-12-16.txt`,
`lighthouse_{mobile,desktop}_2026-12-16.json`,
`lighthouse_baseline_build_2026-12-16.json`.

## Needs

Nothing blocking. The PR is ready for review; merge and deploy are the Captain's call — the
brief says do not merge and do not deploy.

## Cost

$0 — no paid services, no new dependency. Lighthouse was already installed outside the
repository at `~/.capy/work/lighthouse` (the repo's lockfile is untouched). One local release
gate, one CI run, ~40 minutes of compute on the existing device.

## Lesson

The entrance key and the CLS budget shared one root shape: state that is correct on the
final frame but wrong for one intermediate frame. Keying on the parent screen looked right
until a sub-route existed, and the rail's grid stretch looked right until the content was
short. Measuring the intermediate frame with `getAnimations()` and PerformanceObserver
`layout-shift` (with its `sources`) is what made both defects concrete instead of a visual
hunch.
