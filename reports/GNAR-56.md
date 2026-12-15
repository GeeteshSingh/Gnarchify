# GNAR-56 — responsive overflow and the desktop checker pane

## Outcome

Reproduced the horizontal overflow on the live public build and fixed it at the root.

- **Live reproduction** (https://livelens.pages.dev, deployment `91b4ff79-7055-4acf-8f09-f30175fd8725`, source `8a902ee`), measured at 390/768/1363/1440 in light and dark:
  - `/#playground` 768 light/dark: `scrollWidth 786`, delta **18 px**
  - `/#playground` 1363 light/dark: `scrollWidth 1381`, delta **18 px**
  - `/` and `/#playground/architecture`: delta 0 at every width/theme.
  - Widest element in every failing case: `.mode-explain` with `right` past `innerWidth`. A real desktop window loses ~15 px to the scrollbar, which makes the same 1381 px right edge ~33 px over the layout viewport — the founder's 34 px.
- **Root cause**: `.mode-explain` is `position:absolute; left:0; width:max-content; max-width:280px`, but on `#playground` its chip is right-aligned (`.pg-head .mode { margin-left:auto }`), so the tooltip grows off the right edge. Only `.topbar .mode-explain` had been flipped to `right:0`. Hidden tooltips still count toward `scrollWidth`.
- **Fix** (`frontend/src/style.css`): flip `.pg-head .mode-explain` to `right:0`; `overflow-wrap:anywhere` scoped to `.mode-explain`, `.checker-workspace`, `.landing`, `.pg`, `.finding-body` and `.count-chip`. No blanket `overflow-x:hidden` anywhere.
- **Desktop checker** (≥1280 px, mobile tabs untouched): `.cw-col` scrolls independently (`max-height: calc(100dvh - 196px)`, `overscroll-behavior: contain`, `scrollbar-gutter: stable`); `.cw-actions` is sticky inside the configuration pane so **Validate design** stays visible at both scroll extremes; panes gained `tabIndex={0}` and a visible focus ring.
- **Harness**: new `frontend/scripts/responsive-harness.mjs`, added to `gate-release.sh`. 64 cases (4 routes × 390/768/1363/1440 × light/dark × collapsed/all-expanded, with a 400-character paragraph and a 64-character identifier injected through the DOM) assert `documentElement.scrollWidth <= clientWidth` and `body.scrollWidth <= clientWidth`, naming the offending element and its right edge on failure. It uses `clientWidth` because mobile shrink-to-fit otherwise inflates `innerWidth` and hides a real overflow (observed 514 px layout width at a 390 px viewport before the wrap fix).

Post-fix: maximum document/body delta **0** across all 64 cases; desktop pane at 1363 and 1440 — pane `scrollHeight 1775 > clientHeight 702`, Validate visible before and after scrolling, neighbouring pane boxes 0.00 px when the form grows, findings in view after Validate, pane scrolls 587/612 px by PageDown, tab order reaches form → Validate → findings with focus rings.

Verification run: `npm run build` + `vite preview`; local release gate PASS (6 harnesses), `npm test` 161 pass, `tsc --noEmit` clean, axe 0 and painted contrast 0 at 1440 and 390 in both themes.

Evidence: `evidence/gnar56_responsive_2026-12-15.md`, `evidence/gnar56-responsive/` (before/after JSON, six screenshots).

## PR

- GeeteshSingh/Gnarchify#52 — `GNAR-56-responsive`, commit `484bea6` (plus this report commit), targeting `main`.
- CI: run **49525342147** — all checks pass, including **RELEASE_GATE** (5m25s).
- Not merged, not deployed.

## Needs

- Merge approval for #52. No other blockers.
- Optional: redeploy to https://livelens.pages.dev after merge to confirm the 34 px observation is gone in production; the current public deployment still runs `8a902ee`.

## Cost

- One local release gate (~6 min), one CI run (~6 min), no paid services or new dependencies.

## Lesson

Hidden absolutely-positioned overlays still contribute to `scrollWidth`, and a `max-width` caps a box without keeping it inside the viewport when it is anchored `left:0` near the right edge. Overflow assertions on mobile must compare `clientWidth`, not `innerWidth`, or browser shrink-to-fit will report a clean pass on a page that is genuinely 124 px too wide.
