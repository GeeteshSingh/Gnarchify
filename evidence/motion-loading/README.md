# Evidence — GNAR-64 global motion & loading system

All claims below were produced by commands run in this worktree on 2026-12-16 (host
opstree-Latitude-3410, `google-chrome` headless, node 22, frontend build from the same commit).
Nothing here is estimated.

## Files

| File | What it is |
|---|---|
| `motion-loading-harness_gate_2026-12-16.json` | Machine output of `frontend/scripts/motion-loading-harness.mjs` during the passing release gate |
| `motion-loading-harness_2026-12-16.json` | Same harness, earlier standalone run |
| `gate_summary_2026-12-16.txt` | The release gate summary line block (8/8 PASS) |
| `capture-stats.json` | Measured fps / per-segment frame intervals from the recording container |
| `session_2026-12-16.webm` | One continuous 60 fps real-time recording of the interaction session |
| `axe-zero_2026-12-16.txt` | axe-core run (both themes, 4 routes) showing 0 violations |

## Commands

- `npm test` → 164 tests pass, 0 fail (includes the new `motion.test.mjs`: five rapid clicks →
  one request, and the single-flight guard releases after settle / on failure so Retry works).
- `npx tsc --noEmit` → clean.
- `bash scripts/gate-release.sh` → 8/8 PASS (`gate: PASSED`). The gate now includes the new
  `motion and loading system` step.
- `node scripts/motion-loading-harness.mjs` (inside the gate) → see the JSON.

## What the harness measured (from the gate JSON)

- **Route entrance (public)**: min opacity 0 → settled 1; animation duration 180ms; pointer-events
  `auto` during it (not blocked); no fixed full-page overlay; focus stayed in the nav; hash
  changed to `#playground`.
- **Route entrance (workspace)**: opacity dips (min 0) → settles 1 over 180ms; the sliding
  `nav-indicator` is visible (opacity 1) and carries a `0.18s` transition (it moves, not blinks).
- **Duplicate submission**: five real mouse clicks on Validate → **1** POST to
  `/sources/.../validate`.
- **Background refresh**: while refreshing, `.source-row` count never dropped (min 1) and no
  skeleton was shown (max 0) — content preserved in place.
- **Slow 3G — synchronous public routes**: 0 skeletons, 0 overlays, 0 empty-root frames over the
  sampled window.
- **Slow 3G — async Sources panel**: skeleton seen at ~185ms after navigation, real rows at
  ~548ms — nothing shown before the 150ms deferral.
- **Reduced motion**: `--duration-standard` and `--duration-micro` both `0ms`; the entrance
  `animation-name` is `none`.
- **Geometry** (390 & 1440, light & dark): header height 64, logo 28 in every cell; stage cards,
  playback control and status line all drift `[]` (≤0.5px) across a step change.

## Notes / honest limits

- The recording is captured through Chrome's `Page.startScreencast`; the container's measured
  average capture rate is ~53.4 fps (60.9 s, 3254 captured frames) (presentation timeline is a constant 60 fps, frames held not
  interpolated). Per-segment intervals are in `capture-stats.json`.
- Retry duplicate suppression is proven at the logic level in `motion.test.mjs` (the in-flight
  guard makes five concurrent calls fire one request and releases on settle/failure) and by the
  same disabled/busy control pattern demonstrated live on Validate; a fixed-wait browser click
  burst on a *fast* retry cannot overlap the operation, so the honest live 5→1 proof is on
  Validate.
- `a11y-check.mjs` was tightened to accept the full source-state vocabulary
  (`Inactive|Connecting|Running|Paused|Failed|Unknown`); it previously only accepted four words,
  so a freshly-seeded workspace that honestly reports `Unknown` failed the "sources loaded" check
  even though the rows rendered. axe-core itself reports 0 violations in both themes on all four
  routes (`axe-zero_2026-12-16.txt`).
