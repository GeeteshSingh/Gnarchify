# Residual polish evidence — GNAR-61

Built bundle verified with `vite preview` over the replay artefacts copied from
`evidence/demo_replay_usgs_verified_2026-12-06/` (`demo.json`, `manifest.json`,
`pipeline_run.json`), both themes. Branch `GNAR-61-polish-residuals` from main `196d699`.

## 1. One simulation disclosure per screen

Visible SIMULATION markers counted by `marker-counts.json` (CDP probe:
visible `.mode[data-mode="simulation"]`, `.tag.example`, `[data-mode="simulation"]`
elements whose text matches `SIMULATION`).

| Screen | Route | Before | After | Kept | Removed |
|---|---|---|---|---|---|
| Landing | `#` | 2 | 1 | Hero disclosure: `SIMULATION · illustrative` mode chip + "Simulated walkthrough — the playground and architecture checker use example values; the Engineering Workspace needs a local runtime." (read before any interaction, qualifies the whole page). | `SIMULATION` corner badge in the Pipeline demonstration panel header (`[data-demo-root] .hero-demo-head .tag.example`). |
| Playground | `#playground` | 3 | 1 | Header `SIMULATION · deterministic scenario` mode chip (near the stage, read before playback). Provenance kept once in the "What is simulated here, and where the records come from" details body (unchanged text). | `SIMULATION` panel badge on the five-stage visual head; `SIMULATION` tag on the About summary (summary wording retained). |
| Checker | `#playground/architecture` | 1 | 1 | The single `SIMULATION` marker on the Architecture panel head — it is the only disclosure on that screen. | None. |

At 390 the checker's Architecture pane is not the active pane, so the marker is off
screen before and after (0 in both columns) — unchanged, pre-existing behaviour.

The `#replay` recorded-run provenance (real USGS run, 2026-12-06, "not live") is a
separate required disclosure and was left untouched.

## 2. Active tab in view on direct deep-link

`main.tsx` `WorkspaceNav` scrolls the `aria-current="page"` rail tab into the rail's
visible box once per mount/route change (direct `scrollLeft` computed from the item's
box, clamped to the rail's range, instant; re-aligned on rAF, `fonts.ready`, `load`,
and a `ResizeObserver` for the late scrollbar-width change). Guarded to the horizontal
rail only (`scrollWidth > clientWidth`), so desktop is a no-op.

New assertion in `responsive-harness.mjs`: for each of the 11 workspace routes at 390
and 768, arriving directly by URL leaves the active tab fully inside the rail.

## Geometry

Header height 64, logo 119.5×28.6, content gutter/pad-left 32, button height 36, panel
pad-left 16, main width per route — identical between main `196d699` and this branch at
1440 (probe `geom-emitted` in the report). No geometry moved.

## Screenshots

`base-*` = main `196d699`; `branch-*` = this branch. 1440 and 390, light.
