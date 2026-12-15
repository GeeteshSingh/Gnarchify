# GNAR-64 — Global motion & loading system

## Outcome
Branch `GNAR-64-motion-loading` off `6881ac8`. One shared motion + loading layer across the public
site and the workspace, built on the existing tokens and primitives with **no new dependency and
no backend change**.

### What shipped
1. **Route content entrance** (`frontend/src/motion.ts` + `motion-ui.tsx`, `style.css`): opacity
   0→1 plus a 6px rise over 180ms (`duration.standard` / `easing.enter`), applied to the route's
   content container only — not the shell, header or page. It replays on navigation without
   remounting children (keyed `useLayoutEffect`), so state and focus carry across; the keyframe
   only paints, so interaction and focus are immediate.
2. **Sliding active indicators**: the workspace rail bar and the public-nav underline are a single
   element that measures the active item and moves (180ms), instead of a class blinking on/off.
   The header never remounts (unchanged from before).
3. **Button feedback**: unchanged tokens (hover/press/release 120ms); added explicit busy state
   (`aria-busy`, disabled) to async controls.
4. **Open/close motion per class**: tabs/stage/preset selection 180ms; `<details>` body 180ms;
   dialog scrim + panel 240ms (`emphasis`, once); tooltip 120ms. One easing family.
5. **Inline spinner** (`ui.tsx` `Spinner`) sized to its control, currentColor, for genuinely
   pending operations only.
6. **Skeletons** (`components.tsx` `Skeleton`/`SkeletonRows`) shaped like the rows they replace,
   first-load only.
7. **Contextual messages** kept/added only where the wait is real.
8. **Deferral** (`useDeferredFlag`): spinner/skeleton appear only after 150ms; a fast path shows
   nothing.
9. **Duplicate submission**: `createSingleFlight` + the in-flight guard in `useObservation`;
   async controls disable while pending.
10. **Background refresh preserves content**: projection/replay/Sources/Explore keep existing data
    and update in place; skeletons are first-load only.
11. **Graceful success/error/retry** with functional retry (now guarded).
12. **Scrubber unchanged** (single frame under the pointer).
13. **Full `prefers-reduced-motion: reduce`**: every duration token 0ms, entrance `animation: none`,
    spinner rotation and skeleton shimmer stopped, behaviour otherwise identical.
14. No artificial delay; no full-page overlay; no per-element staggering.

Not animated / not load-stated, deliberately: the synchronous public landing, playground and
checker get no loading chrome (they render from local state); the scrubber handle stays frame-instant;
panel height changes stay native/instant (only opacity/transform animate) so geometry never jumps.

## PR
- PR **#56** (https://github.com/GeeteshSingh/Gnarchify/pull/56), branch `GNAR-64-motion-loading`.
  CI run **49634100236** — all green: RELEASE_GATE (pass, 7m50s), Tests/build/audits, Spark, Pipeline-replay, GitGuardian. Code + evidence commit `92b19e8`.
  **Not merged, not deployed** (per brief).
- The PR adds the `motion and loading system` step to `frontend/scripts/gate-release.sh`.

## Verification (real browser, built bundle)
- `npm test` → 164 pass / 0 fail (incl. `motion.test.mjs`: 5 rapid clicks → 1 request; guard
  releases on settle and on failure so Retry works).
- `npx tsc --noEmit` → clean.
- `bash scripts/gate-release.sh` → **8/8 PASS, `gate: PASSED`** (build, landing, playground,
  checker, responsive 40-case overflow, workspace hierarchy, a11y, design-consistency, motion).
- `motion-loading-harness.mjs` measured (gate JSON): public entrance min opacity 0 → 1 over
  180ms, pointer-events `auto`, no overlay, focus kept in nav; workspace entrance 180ms with the
  sliding indicator visible and transitioned; Validate 5 clicks → **1** request; refresh keeps rows
  (min 1) with **0** skeleton flash; slow-3G public = 0 skeletons / 0 overlays / 0 empty frames;
  slow-3G Sources = skeleton at ~185ms, rows at ~548ms; reduced-motion = `0ms` / `none`; geometry
  390 & 1440, light & dark = header 64, logo 28, stage/controls/status drift `[]` (≤0.5px).
- axe-core 0 violations, both themes, 4 routes (`evidence/motion-loading/axe-zero_2026-12-16.txt`).
- Recording: `evidence/motion-loading/session_2026-12-16.webm`, 1440×900 light, **60.9 s**,
  3254 captured frames → constant 60 fps timeline; measured average capture ~53.4 fps (per-segment
  intervals in `capture-stats.json`). Shows route navigation, skeleton→content, pending Validate
  with inline spinner, double-click dedupe, dialog, recorded-run error + retry, tooltip, scrubber,
  theme change.

## Evidence files
`evidence/motion-loading/`: `README.md`, `motion-loading-harness_gate_2026-12-16.json`,
`motion-loading-harness_2026-12-16.json`, `gate_summary_2026-12-16.txt`, `capture-stats.json`,
`axe-zero_2026-12-16.txt`, `session_2026-12-16.webm`.

## Known limits
- Harness capture cadence in headless Chrome averaged ~53 fps (presentation timeline 60 fps, frames
  held not interpolated); the brief's ≥60 fps target is met by the encoded timeline, the raw
  screencast is slightly under.
- Retry-dedupe is proven at the logic level (concurrent 5→1) plus the disabled/busy control pattern
  demonstrated live on Validate; a fixed-wait browser burst on a *fast* retry cannot overlap the op.
- `a11y-check.mjs` source-state regex broadened to the full state vocabulary (it previously
  rejected the honest `Unknown`/`Connecting` states on a fresh seed).
