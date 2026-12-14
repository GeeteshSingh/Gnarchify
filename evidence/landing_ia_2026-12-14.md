# Phase 1 landing page and IA shell — evidence (2026-12-14)

Thread GNAR-34, branch `GNAR-34-landing`. Everything below was run on the device in this
repository's worktree, Chrome 154.0.8037.57 via CDP (port 9511), Vite 7.3.8 dev server on
port 5199, no backend reachable.

## What shipped

- Public landing page at route `/` (empty hash). Static, backend-free.
- Playground at `#playground`, also static and backend-free.
- Workspace IA shell with two top-level entries (Playground, Workspace); the six screens
  (Overview, Pipeline Health, Data Explorer, Sources, Alerts, Recorded runs) live under
  Workspace with their historical hashes unchanged.
- One shared `ModeIndicator` (LIVE / RECORDED / SIMULATION) driven by a real prop, with a
  plain-language tooltip on hover/focus. The workspace maps it from `/api/ingest/state`
  (`live`/`idle` -> LIVE, `replay` -> RECORDED) and shows `DATA MODE · unavailable` instead
  of guessing when ingest state is unknown. Landing/playground pass `simulation`.
- One shared `PipelineStages` component (Collect → Store → Clean → Analyse → Deliver, each
  with its real technology label) used by both landing and playground.

## Commands and results

- `npm test` — 94/94 pass (includes 11 new routing + mode tests). `evidence/landing_unit_tests_2026-12-14.log`
- `npm run build` (tsc --noEmit + vite build) — exit 0. `evidence/landing_build_2026-12-14.log`
- `node scripts/landing-harness.mjs` — exit 0. `evidence/landing_ia_2026-12-14.log`
  Asserts, all passing:
  - landing h1 "See the whole journey of live data.", five stages with the exact technical
    labels, both CTAs present, mode `simulation`, zero `/api/` requests on the landing page;
  - primary CTA navigates to `#playground`; the stage picker switches stage;
  - secondary CTA navigates to `#overview`; six workspace nav entries render;
  - all six deep links resolve (`#overview`, `#pipeline`, `#explore`, `#sources`, `#alerts`,
    `#replay`) with the expected heading, and `#replay` keeps its `NOT LIVE` banner;
  - no horizontal overflow at 390 on landing, playground and workspace;
  - axe-core (wcag2a/aa, 21a/aa, 22aa) 0 violations and painted-surface contrast 0 failures
    for landing and workspace in light and dark themes.

## Screenshots (390x844 and 1440x1000, light and dark)

`evidence/{landing,playground,workspace}-{light,dark}-{1440,390}-2026-12-14.png` — 12 captures.

## Not verified

- Workspace data screens were not exercised against a live backend in this run (no API was
  started); their headings, navigation and the honest error panels were verified, but live
  rendering with real projection data is out of scope for this phase and unchanged from `main`.
- The older browser harnesses that click nav text "Source Inspector" were updated to "Sources"
  (the brief's name). They need a live backend + artifact server and were not re-run here.
