# GNAR-56 — 34 px horizontal overflow and the desktop checker pane

Run: 2026-12-15, `opstree-Latitude-3410` (Linux x86_64), Node 22.23.1, Chromium 159.0.8154.6
(`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`, driven over CDP on 9566).
Built bundle: `frontend/dist` served by `vite preview` on 127.0.0.1:5399. Live comparison:
https://livelens.pages.dev (deployment `91b4ff79-7055-4acf-8f09-f30175fd8725`, source `8a902ee`).

## Reproduction (before the fix, live URL)

Command: `node ~/.capy/work/gnar56/measure.mjs` (BASE=https://livelens.pages.dev).
Raw output: `live_overflow_before_2026-12-15.json`. Delta = `documentElement.scrollWidth - innerWidth`
(= `body.scrollWidth - innerWidth` in every failing case).

| Route | Width | Theme | documentElement.scrollWidth | body.scrollWidth | Delta | Widest element |
|---|---|---|---|---|---|---|
| `/#playground` | 768 | light | 786 | 786 | 18 | `.mode-explain` (right 786.1 > 768) |
| `/#playground` | 768 | dark | 786 | 786 | 18 | `.mode-explain` |
| `/#playground` | 1363 | light | 1381 | 1381 | 18 | `.mode-explain` (right 1381.1 > 1363) |
| `/#playground` | 1363 | dark | 1381 | 1381 | 18 | `.mode-explain` |
| `/` and `/#playground/architecture`, all four widths, both themes | | | | | 0 | — |

The founder reported 34 px. The same defect produces 18 px under CDP's synthetic metrics; in a real
desktop window the same 1363 px viewport loses ~15 px to the vertical scrollbar, so the tooltip's
right edge (1381.1) lands ~33 px past the layout viewport — the reported 34 px. The defect, element
and direction are the same; the exact number depends on scrollbar width. Note `#home` and the other
workspace routes were not measured on the live host in this first pass; they are covered on the built
bundle below.

## Root cause

`.mode-explain` is the mode chip's explanatory tooltip: `position: absolute; left: 0; width:
max-content` with `max-width: 280px`. Its `max-width` caps its own width but is anchored to the
chip's left edge. On `#playground` the chip is right-aligned by `.pg-head .mode { margin-left: auto }`,
so the 280 px tooltip starts near the viewport's right edge and extends past it. Only `.topbar
.mode-explain` was flipped to `right: 0`; the playground header was not. Hidden tooltips still
contribute to `scrollWidth`, so the overflow exists before any hover.

## Fix

- `frontend/src/style.css`: `.topbar .mode-explain, .pg-head .mode-explain { left: auto; right: 0; }`
  — the tooltip flips to the chip's right edge where the chip is right-aligned.
- `frontend/src/style.css`: `.mode-explain { overflow-wrap: anywhere; }` and
  `.checker-workspace, .landing, .pg { overflow-wrap: anywhere; }` so long unbroken copy or
  identifiers wrap instead of widening a container. No container uses `overflow-x: hidden` as a
  patch.
- `frontend/src/style.css`: `.finding-body { overflow-wrap: anywhere; }`,
  `.count-chip { max-width: 100%; overflow-wrap: anywhere; }` for badge/evidence text.
- Desktop checker (min-width 1280 px): `.cw-col` scrolls independently
  (`max-height: calc(100dvh - 196px); overflow-y: auto; overscroll-behavior: contain;
  scrollbar-gutter: stable`), and `.cw-config .cw-actions` is `position: sticky; bottom: …` inside
  the configuration pane so **Validate design** stays visible while editing. Mobile tab behaviour
  (`max-width: 767px`) is untouched.
- `frontend/src/routes/ArchitectureChecker.tsx`: each pane gets `tabIndex={0}` so the scrollable
  panes are keyboard-focusable and scrollable (visible focus ring added in CSS).

## Post-fix verification (built bundle)

Harness: `frontend/scripts/responsive-harness.mjs`, run in `gate-release.sh`.

```
cd frontend && npm run build
npx vite preview --host 127.0.0.1 --port 5399 --strictPort
LIVELENS_FRONTEND_PORT=5399 CHROME_DEVTOOLS=9566 \
  SCREENSHOT_DIR=~/.capy/work/gnar56/shots node scripts/responsive-harness.mjs
```

64 cases = 4 routes (`/`, `/#playground`, `/#playground/architecture`, `/#home`) × 4 widths
(390, 768, 1363, 1440) × 2 themes × 2 states (collapsed, all `<details>` open + advanced fieldset
open + a 400-character paragraph and a 64-character `topic-…` identifier injected through the DOM).
`documentElement.scrollWidth <= documentElement.clientWidth` and `body.scrollWidth <=
clientWidth` in every case; maximum delta 0. Comparison uses `clientWidth`, not `innerWidth`,
because mobile emulation shrink-to-fit makes `innerWidth` grow to the content width and would mask
a real overflow (it did before this change: 514 px layout width at a 390 px viewport).

Raw: `responsive_harness_2026-12-15.json`.

Desktop pane, at both 1363 and 1440:
- configuration pane scrolls independently (`scrollHeight 1775 > clientHeight 702`);
- Validate's box stays inside the viewport before scrolling and after scrolling to the pane bottom;
- configuration, diagram and findings pane boxes are identical (0.00 px) before and after closing
  and reopening the advanced fieldset;
- findings pane remains fully in view after Validate;
- keyboard: pane focusable and scrolled 587 px (1363) / 612 px (1440) by PageDown; tab order reaches
  inputs, Validate and the findings disclosures; every input/select/button/summary shows a focus ring.

Other checks: `npm test` 0 failures, `npm run build` (tsc + vite) clean, `architecture-harness.mjs`
green (axe 0 / painted contrast 0 at 1440 and 390, both themes), `gate-release.sh` green.

## Screenshots

`live-playground-768.png`, `live-playground-1363.png`, `live-architecture-1363.png` (before) and
`after-playground-768.png`, `after-playground-1363.png`, `after-architecture-1363.png`.
