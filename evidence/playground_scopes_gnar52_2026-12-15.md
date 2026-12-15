# GNAR-52 — playground counter scopes, failure CTA, recorded-run honesty, layout stability

Date: 2026-12-15. Branch `GNAR-52-playground-counters` from `main` 007338d.
Host: opstree-Latitude-3410 (paired device), Linux x86_64. Node v22.23.1, npm ci,
Vite 7.3.8, TypeScript 5.9.3, axe-core 4.11.1, Chromium 154 via CDP 9512.
Served with `vite preview --port 5299` (never `npm run dev`; inotify EMFILE on this host).

## Reproduction against the public build

Fresh controlled browser context, `https://livelens.pages.dev` (deployment eded81a0, source 007338d).
Script `/tmp/repro52.mjs`; raw JSON `deployed-report.json`; screenshots in `before/` and
`repro52/`.

| Item | Reproduced | Evidence |
|---|---|---|
| 1. Counter scopes | yes | stage tiles rendered `12 records received`, `0 records stored` … with no run/step scope; `counter-scope-note` absent (query returned null). |
| 2. Equations | primary held; second absent | every step of every scenario: `received = accepted + quarantined + pending` (32/32 steps); no window/anomaly equation was shown anywhere. |
| 3. Failure CTA | yes | landing link `Replay a failure and its recovery` → `#playground` (generic Normal scenario; `#scenario-select` value `normal`). |
| 4. Red/amber semantics | held (not a defect) | source-failure steps 4–5: `collect=failed`, other four `degraded`, never all-red. |
| 5. Recorded Run honesty | yes | `#replay` heading `Recorded pipeline run`, eyebrow `DEMO REPLAY`, banner `HISTORICAL REPLAY · NOT LIVE`; table showed `Unscored · zero mad` and `Unscored · insufficient baseline` with no definition of unscored or MAD; no playback range present. |

The deployed build had no horizontal overflow at 390 (scrollWidth 390) and no replay controls,
so no scrub implication existed there — the wording was fixed rather than a control added.

## Change

- `frontend/src/routes/Playground.tsx`: each counter shows `run total, steps 1–N`; a group note
  states the scenario and cumulative range; a per-step identity `N records = R recorded + S
  synthetic`; `#playground?scenario=<id>` deep links; contextual failure CTA.
- `frontend/src/routes/Landing.tsx`: failure CTAs deep-link to `#playground?scenario=source-failure`.
- `frontend/src/PipelineStages.tsx` + `style.css`: permanent `[data-event-slot]` in all five
  stage cards (badge hidden, not removed), reserved status-row and hero-note heights.
- `frontend/src/main.tsx`, `routes/Home.tsx`, `mode.ts`, `routes/Alerts.tsx`: `Recorded Run`
  labelling, `recorded windows = scored + unscored` identity, one-sentence definitions of
  unscored window and MAD.
- `frontend/src/routes.ts`: `#playground?…` resolves to the playground.
- `frontend/scripts/playground-harness.mjs`: per-step equation asserts, origin-equation assert,
  non-empty scope asserts, first/middle/last red-amber asserts, handover geometry and EVENT-slot
  asserts.

## Verification

Commands run (all in `frontend/` unless noted):

```
npm ci
npx tsc --noEmit                       # exit 0
npm run build                          # dist/assets/index-Dk0TyZIG.js 461.00 kB / 134.54 kB gzip
npm test                               # 149 pass, 0 fail
SCREENSHOT_DIR=../evidence/playground_gnar52_2026-12-15 \
  CHROME_DEVTOOLS=9512 LIVELENS_FRONTEND_PORT=5299 node scripts/playground-harness.mjs   # exit 0
```

Harness output (`playground-harness-transcript.json`):

- 16 geometry runs: four scenarios × every step × {light, dark} × {1440×900, 390×844}.
  Maximum delta for every card, connector pseudo-style (`content/top/right/font-size`), controls,
  playhead row: **0.00 px** (threshold 0.5 px). Status line measured by position only; its text
  width legitimately varies with the step title.
- Landing: `[data-event-slot]` count 5 at every hero step, through Degrade Clean on and off, both
  themes and viewports; badge-in-slot overflow **0.00 px**; no box moved beyond 0.5 px.
- axe: 0 violations and 0 painted-contrast failures in light/dark at 1440 and 390; no 390 overflow.
- Equations: `received = accepted + quarantined + pending` and `arriving = recorded + synthetic`
  asserted at every step of all four scenarios.

Recorded Run after the change (`after/replay-*.png`, checked at 1440 and 390):
heading `Recorded Run`; `10 recorded windows = 0 scored + 10 unscored`; both definitions present;
no range input (no playback exists, so none is implied).

Deep link after the change: `href="#playground?scenario=source-failure"`, click lands at
`#playground?scenario=source-failure`, `#scenario-select` = `source-failure`, step 0.

Screenshots: `before/` (public build) and `after/` (branch preview) `stage-{1440,390}-{light,dark}.png`,
plus `playground-<scenario>-{light,dark}-{1440,390}.png` and per-step captures.

## Limits

- Geometry uses `getBoundingClientRect` in document coordinates; CSS pseudo-element connectors
  are measured by their computed `content/top/right/font-size`, not a rect (they have no box).
- The 390 status-row reserve is 90 px, the tallest observed row across all scenarios; shorter
  scenarios keep the same reserve so nothing moves between steps.
- No deploy was performed; this evidence is from the branch build only.
