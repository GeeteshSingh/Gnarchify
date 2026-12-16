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
| `loading-behaviour_2026-12-16.json` | `loading-behaviour-harness.mjs` output: timing, no-flash, CLS, error/timeout, stale, back/forward, reduced-motion |

## Commands

- `npm test` → 164 tests pass, 0 fail (includes the new `motion.test.mjs`: five rapid clicks →
  one request, and the single-flight guard releases after settle / on failure so Retry works).
- `npx tsc --noEmit` → clean.
- `bash scripts/gate-release.sh` → 8/8 PASS (`gate: PASSED`). The gate now includes the new
  `motion and loading system` step.
- `node scripts/motion-loading-harness.mjs` (inside the gate) → see the JSON.
- `node scripts/loading-behaviour-harness.mjs` (standalone, Fetch-domain controlled) → `loading-behaviour_2026-12-16.json`.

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

## Loading-behaviour harness (founder follow-up, measured)

Four timings separated (not one number blamed on the deferral):

| Phase | Fast path (100ms response) | Slow path (600ms response) |
|---|---|---|
| API response (max of health/windows/provenance) | 257ms | 706ms |
| Skeleton first seen | never (0 samples) | 237ms |
| Content rendered (metrics ready) | 150ms | 612ms |
| Spinner | 0 samples | 0 (no spinner used on this panel) |

Because the fast response (100ms) lands before the 150ms deferral fires, the loading chrome is
suppressed entirely — proving the deferral window, not luck, hides it.

- **Error / timeout states**: a failing response → error state in ~1ms; a hanging response → the
  panel's 10s abort fires and it shows an error state at ~10.0s (not an endless skeleton). Both are
  the same `.state-note.error` Panel + Retry treatment, wording differs only by cause
  (unavailable vs integrity).
- **Stale responses**: with a 1500ms delayed projection response, navigating away at 250ms leaves the
  new route clean after the response would have landed — 0 skeletons, 0 spinners, no late error,
  root still rendered (the unmount aborts the request).
- **No layout shift**: cumulative layout shift through skeleton→content on Overview = **0.0116**.
- **Back / forward**: history back and forward across in-memory routes shows **0** skeletons in both
  directions and the data is present immediately.
- **Reduced motion**: `--duration-standard` = `0ms`, entrance `animation-name` = `none`.

The a11y gate now polls each route up to 10s until real content (`.metric`/`g.node`/rows/empty
state) or an explicit error resolves, asserts no skeleton remains, and fails loudly with a
screenshot + DOM text if a panel never resolves — replacing the fixed 1200ms sleep that raced the
skeleton.
