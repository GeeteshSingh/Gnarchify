# Harness gate and inventory

LiveLens keeps two layers of automated checks:

- **Unit tests** (`frontend/scripts/*.test.mjs`, run by `npm test`) cover pure logic: the hash
  router, the chart projection, the checker rule engine, playground state, and the workspace
  contracts. They need no browser and run on every CI push.
- **Browser harnesses** (`frontend/scripts/*-harness.mjs`, plus `a11y-check.mjs`) drive the real
  built bundle in headless Chrome over the DevTools protocol and assert what a person actually
  sees: route identity, capture distinctness, playground playback, checker findings, workspace
  hierarchy, axe and painted contrast. They are the only checks that render the app.

`vite dev` cannot start on some hosts (inotify `EMFILE`) and silently broke a capture run in the
past. Every harness therefore runs against the **built bundle served by `vite preview`**, never
`npm run dev`. The proxy in `vite.config.ts` applies to `preview` exactly as it does to `server`,
so workspace routes reach the local API through `vite preview`.

## The release gate

```
frontend$ npm run gate:release
```

The npm script is a one-line wrapper around [`frontend/scripts/gate-release.sh`](../frontend/scripts/gate-release.sh),
which:

1. builds the production bundle (`npm run build`);
2. seeds a SQLite projection and sources store, then starts `livelens.api:app`, `vite preview`
   and headless Chrome, all on loopback (`LIVELENS_API_PORT` 8177, `LIVELENS_FRONTEND_PORT` 5277,
   `CDP_PORT` 9447 by default — every value is overridable);
3. runs the maintained harnesses **in sequence**, each against its own `SCREENSHOT_DIR`, and
4. prints a pass/fail summary and exits non-zero if any harness fails.

No broker, no external service, no secret, no paid resource. It runs in CI in the `release-gate`
job (see `.github/workflows/ci.yml`) as well as locally.

### What the gate runs

| Step | Harness | Asserts |
| --- | --- | --- |
| capture identity | `landing-harness.mjs` | route `data-route="landing"`, one `<h1>`, landing/playground deep links, first-viewport fit, both themes byte-distinct captures, axe 0 + painted contrast 0 |
| playground scenarios and playback | `playground-harness.mjs` | all four scenarios walked step by step, `SIMULATION` chips, playback states, zero backend calls, keyboard operation, reduced motion, axe 0 + contrast 0 |
| checker rules | `architecture-harness.mjs` | passing and failing starters, live re-validation, finding expansion, keyboard, 0 overflow at 390, axe 0 + contrast 0 |
| workspace hierarchy | `workspace-hierarchy-harness.mjs` | 13 routes × light/dark × 1440/390, unique `data-route` + one `<h1>`, no byte-identical captures, rail keyboard order, empty-state honesty, axe 0 + contrast 0 |
| accessibility and contrast | `a11y-check.mjs` | dashboard routes at four viewports in both themes, axe WCAG-tagged audit, painted-text contrast with an SVG-fill-aware probe and a probe self-test, focus-ring visibility, keyboard activation, reduced-motion |

## Inventory

Status legend: **maintained** = wired to an invoker and green on current `main`; **repaired** =
was stale, fixed in this change; **legacy** = phase-specific evidence harness, not wired to
`npm test`/CI and superseded for ongoing use; **unit** = `npm test`.

| Harness (frontend/scripts) | Assertion focus | Invoked by |
| --- | --- | --- |
| `landing-harness.mjs` | **repaired** — landing/playground identity, captures, deep links, a11y | gate, `run-landing-harness.sh` |
| `playground-harness.mjs` | **maintained** — playground scenarios, playback, a11y | gate |
| `architecture-harness.mjs` | **repaired** — checker rules, keyboard, a11y | gate |
| `workspace-hierarchy-harness.mjs` | **maintained** — workspace hierarchy, route identity, a11y | gate, `run-hierarchy-harness.sh` |
| `a11y-check.mjs` | **repaired** — dashboard axe/contrast/focus/keyboard | gate |
| `polish-harness.mjs` | legacy — pre-redesign surface sweep; stale `[data-control="play"]` | `run-polish-harness.sh` |
| `workspace-harness.mjs` | legacy — Phase 4 workspace evidence numbers | `run-workspace-harness.sh` |
| `sources-harness.mjs`, `sources-a11y.mjs`, `sources-shots.mjs` | legacy — Data Sources UI against the reference contract server | none |
| `analytics-check.mjs`, `chart-bounds-check.mjs`, `visual-invariants.mjs`, `hig-check.mjs`, `e2e-check.mjs`, `integration-check.mjs`, `states-check.mjs`, `override-check.mjs`, `browser-check.mjs`, `observations-check.mjs`, `replay-check.mjs`, `replay-regression-check.mjs`, `usgs-check.mjs`, `tones-render.mjs` | legacy — phase- and incident-specific evidence sweeps | none |
| `explorer.browser.mjs`, `health-workspace-check.mjs`, `health-workspace-evidence.mjs`, `web-quality-probe.mjs`, `demo-capture.mjs`, `demo-assemble.mjs`, `ux-review-2026-12-15.mjs`, `accessibility-check.mjs` | legacy — one-off captures/probes for a specific ticket | none |
| `*.test.mjs` | unit — router, projection, chart, checker rules, playground, workspace | `npm test` |

`accessibility-check.mjs` (the older nav-button axe sweep, hardcoded to port 5173) is superseded
by `a11y-check.mjs` and the axe/contrast sweeps in the harnesses above; it is left in place as
historical evidence and is not invoked anywhere.

`polish-harness.mjs` and `workspace-harness.mjs` target the pre-redesign playground and workspace
DOM and are not green on current `main` (for example `polish-harness.mjs` still clicks a removed
`[data-control="play"]`). Their coverage is subsumed by `workspace-hierarchy-harness.mjs` and
`a11y-check.mjs`, which are the maintained a11y paths named above; they are kept as historical
runners and marked legacy rather than deleted.

## What this change repaired or retired

- `landing-harness.mjs` asserted workspace headings from before the IA rename
  (`Activity overview`, `Pipeline health`, `Data explorer`). Updated to the current headings
  (`Activity and analytics`, `Data journey`, `Explore data`, `Recorded runs` / `Recorded pipeline run`).
- `architecture-harness.mjs` expected the removed `.checker-result` container and an old page
  heading. Updated to the current tabbed checker (`Architecture checker`, `#cw-panel-findings`).
- `a11y-check.mjs` asserted a "Workload classification" panel on the Sources list (it now lives on
  the Source Detail page) and anomaly rows the shipped seed does not produce. Relaxed to assert
  the Sources list loads, and that Alerts renders either rows or an explicit empty state.
- The gate also surfaced a real contract bug: the frontend health-snapshot parser capped
  `check.reason` at 160 characters while the API emits longer reasons, so the Overview "Pipeline
  health" panel silently showed "could not be read". The bound is raised to 400 characters
  (`frontend/src/health.ts`).

Nothing is deleted: every retired harness is retained as evidence and recorded here so it cannot
rot silently.
