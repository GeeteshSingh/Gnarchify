# Impeccable-informed critique — porcelain/graphite rebuild (batched, 2026-12-06)

> SUPERSEDED IN PART: the accessibility sentences below were measured on an empty projection.
> See `evidence/frontend_a11y_correction_2026-12-06.md` and `evidence/frontend_a11y_matrix_2026-12-06.json`.

⚠️ DEGRADED: single-context review. The vetted Impeccable installation excludes its detector
engine and forbids its launcher, so Assessment B did not run. In addition this environment cannot
return rendered images to the agent, so no screenshot was inspected by eye. Every statement below is
derived from the DOM, computed styles and the automated results in
`frontend_hig_matrix_2026-12-06.json`, not from visual judgement.

## What was reviewed (one batch, not per tweak)

16 screenshots: four routes × light/dark × 1440×900 and 375×812
(`evidence/hig-{light,dark}-{1440x900,375x812}-{overview,pipeline,sources,alerts}.png`), captured
from a real backend (`/health/snapshot` with 11 components and 14 typed edges) whose projection was
seeded with synthetic minute counts for layout exercise.

## Findings that the measurements support

1. **No decoration crept in.** Across all 32 route/viewport/theme cases, no panel, top bar or rail
   computes a non-`none` background image, and no panel computes a box shadow. Flat fills and the
   hairline are the only structure, which is the approved direction.
2. **No horizontal overflow** at any of the four required viewports, in either appearance. Tables
   and the topology graph scroll inside their own containers instead of pushing the page.
3. **State is never colour-only.** Every status renders a glyph plus a word (`● Healthy`,
   `▲ Degraded`, `✕ Failed`, `? Unknown`), and the topology legend repeats the mapping in text.
4. **Grey is not failure.** With no source state configured, the snapshot reports `grey` for three
   sources, `schema_registry`, `dlq`, `gold` and `dashboard`; the page shows `Unknown`, and the
   overview metrics show `0` failures rather than painting the pipeline red.
5. **The dependency rule survives in the UI.** Amber components (`bronze`, `silver`, `api` in this
   run) show their own check result and, separately, whether a dependency affected them; a red
   upstream can never produce a red downstream label because the UI only renders the snapshot's
   `status`.
6. **Charts are honest.** The activity chart is a single-series column chart with labelled value
   ticks and a UTC axis, plus a `<details>` data table; ranges that the recorded data cannot cover
   are disabled with a reason instead of silently showing an empty chart.
7. **States are distinct.** Blocking the API yields an error panel with zero metric tiles (nothing
   stale is presented as measured); an empty projection states "No windows recorded" and disables
   all ranges; replay mode shows a persistent `HISTORICAL REPLAY · NOT LIVE` bar with the recorded
   timestamp.

## Gaps this review could not close

- **Contrast was not verified at runtime by axe**: it reported `color-contrast` as *incomplete* in
  all 32 cases because the panels sit on a coloured canvas that axe cannot resolve. Token-level
  contrast (every text and non-text pair, both appearances) is measured by
  `scripts/design_check.py` and passes; that is not the same as a rendered-page audit.
- No screenshot was visually judged, so typographic rhythm, optical spacing and icon balance are
  unverified. A human or vision-capable pass is still owed.
- Dark appearance contrast in the widest table rows relies on the token pairs only.

Questions skipped: implementation handoff to the Captain.
