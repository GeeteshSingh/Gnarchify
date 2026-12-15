# GNAR-61 — Residual polish: one simulation disclosure per screen + deep-link rail tab

## Outcome
Both residual items shipped on branch `GNAR-61-polish-residuals`.

1. **One simulation disclosure per screen.**
   - Landing: 2 → 1. Kept the hero mode chip (`SIMULATION · illustrative`) plus the
     "Simulated walkthrough…" paragraph, read before interaction and qualifying the whole
     page. Removed the `SIMULATION` corner badge on the Pipeline demonstration panel.
   - Playground: 3 → 1. Kept the header `SIMULATION · deterministic scenario` chip; the
     provenance body ("What is simulated here, and where the records come from") is retained
     once, unchanged. Removed the stage-head panel badge and the About-summary tag.
   - Checker: 1 → 1. Its single Architecture-panel marker is the only disclosure on that
     screen, so it stays.
   - `#replay` recorded-run provenance (real USGS run, 2026-12-06, not live) left as is.

2. **Active tab in view on direct deep-link (≤1023px).** `WorkspaceNav` now scrolls the
   `aria-current="page"` tab fully inside the horizontal rail on mount/route change using a
   computed, clamped `scrollLeft` (instant; re-aligned on rAF, `fonts.ready`, `load`, and a
   `ResizeObserver` for the late scrollbar-width change). Desktop is a no-op. New assertion
   in `responsive-harness.mjs`: 11 workspace routes × 390/768 must leave the active tab fully
   inside the rail.

## PR
- PR **#55** — https://github.com/GeeteshSingh/Gnarchify/pull/55
- Head SHA **1acc22f5dd55e0c115a0f75e0b7a4209ff4dd455**
- CI run **49575416529** (RELEASE_GATE + Tests + PIPELINE_REPLAY + SPARK_PROFILE)
- Not merged, not deployed (per brief).

## Verification
- `npm test`: 160/160. `tsc --noEmit` + `vite build`: clean. axe 0.
- `responsive-harness.mjs`: overflow matrix 0 across 64 cases; 22 rail deep-link checks pass.
- `design-consistency-harness.mjs`: 41/41.
- `gate-release.sh`: PASSED (all 7 harnesses) — `evidence/polish-residuals/gate-release.log`.
  (First gate run had two flaky failures — architecture `clickStarter` unsettled await and
  workspace-hierarchy missing seeded priority item — both shared-Chrome timing; the clean
  rerun passed all seven. Both logs are kept.)
- Marker counts: `evidence/polish-residuals/marker-counts.json` (landing 2→1, playground 3→1,
  checker 1→1). Screenshots base/branch at 1440 and 390 light in the same folder.
- Geometry vs main `196d699` at 1440: header 64, logo 119.5×28.6, gutter 32, button 36,
  panel pad 16, main width per route — identical (0 px).

## Needs
Merge approval is the Captain's; PR is open and CI is green.

## Cost
$0. No new dependency.

## Lesson
`scrollIntoView({inline:'center'})` clips the last item in a horizontal rail and mis-handles
the late scrollbar-width change; computing `scrollLeft` from the item's box, clamped to the
rail range and re-aligned on `ResizeObserver`, is deterministic.
