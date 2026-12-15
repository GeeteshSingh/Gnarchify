# Before / after per defect (GNAR-59)

All "before" values were measured on the public build `https://livelens.pages.dev` (deployment
`991b165d`, source `08f3115`) with headless Chrome at 1440×900 unless stated. All "after" values were
measured on the built bundle of this branch served by `vite preview`. Screenshots are in `before/`
and the `after-*.png` files; the harness table is `design-consistency.json`.

## 1. EVENT and DEGRADED badges overlap (landing Clean stage)

| | Before | After |
|---|---|---|
| Event badge box | x 907.5, y 314.0, 66.8×21.7 (`bottom` 335.7) | x 906.7, y 318, 66.8×22 (`bottom` 340) |
| Degraded flag box | x 907.5, y 320.0, 64.7×15.7 (`bottom` 335.7) | x 906.7, y 344, 64.7×16 |
| Intersect | **true** — both occupy the same slot | **false** — flag sits on its own row below |
| `elementFromPoint` at overlap | `stage-flag` (hiding the event text) | n/a (no overlap) |

Screenshots: `before/live-badge-overlap.png` (text "EVENT" and "DEGRADED" overprinted) vs
`after-landing-degraded.png` (both legible, stacked).

Root cause: `.stage-flag` was `position:absolute; top:50%` over the event slot. Fix: the
`.stage-badge-slot` is a wrapping flex row with a real gap and the flag is in normal flow. Verified
non-intersecting at 390, 768, 1363 and 1440 in both themes and in the degraded state (`collision` in
`design-consistency.json`, 8/8 pass).

## 2. Recorded Run tooltip / header obscured by the recording banner

| | Before | After |
|---|---|---|
| Sticky banner `top` | `0` | `64px` (`size.header-bar`) |
| Banner `z-index` | `4` (above the header's `3`) | `2` (below the header's `3`) |
| `elementFromPoint` at the mode-chip centre after scrolling 320px | `replaybar` — the header chip was covered | `mode-label` — the chip and its tooltip stay on top |

Screenshots: `before/live-replay-tooltip.png`. After values in `design-consistency.json → replay`
(`chipCoveredByBanner:false`, `chipVisible:true`, `barTop:64`).

## 3. Sidebar background ends before the full content area

| | Before | After |
|---|---|---|
| Rail painted column | sticky rail box only (`height: 100vh − 64px`), leaving the canvas visible below on tall content | `.layout` paints the full-height raised column plus a 1px rule at `size.nav`; covered at every content height |
| `layoutBottom` vs `railBottom` (Sources, 1440×900) | layout 953 > rail 900, strip exposed | layout 953, painted background spans the whole column; `painted:true` |

Screenshot: `after-sidebar.png`. Asserted on #home, #sources and #replay (`sidebar`).

## 4. Different logo, header and button treatments between routes

| Metric (1440×900 light) | Before | After |
|---|---|---|
| Public header height | 53 | 64 |
| Workspace header height | 64 | 64 |
| Logo vertical offset | 8 (public) vs 14 (workspace) | 18 in every shell |
| Logo box | 28×28 both | 28×28 both (`size.logo`) |
| Primary action colour | landing blue `.button.primary` vs workspace black `.action.primary` | LiveLens blue everywhere |
| Button height | `.button` 44 vs `.action` 36 | 36 (`size.control`) everywhere |

Unified through shared `Brand`, `size.header-bar`, `size.logo` and one blue primary.

## 5. Inconsistent content margins and panel padding

| Metric | Before | After |
|---|---|---|
| Content gutter | main 40, `.pg`/`.landing`/checker 32 | 32 (`size.content-gutter`) on every route |
| Panel inner padding | `.panel` 24, hero-demo 20, pg-visual 16/20/20, cw-col 12/16 | 16 (`size.panel-pad`) on every panel-like surface |
| App page-title step | 24 (playground/checker), 36 (workspace), 24 (replay) | 24 (`font.size.title-lg`) on all app routes; landing hero is the Persuade exception |

Bounding-box parity runs at 390/1440, light/dark: header height, logo box, page-title font, button
height, icon-button size, content gutter and panel padding all identical (`parity`, 7 assertions × 4
viewport/theme combos).

## 6. Repeated simulation labels / technical explanation

- Landing keeps one simulation disclosure next to the demo (the `SIMULATION` chip + the
  "Simulated walkthrough…" line) and one failure explanation note; duplicate explanatory prose was
  folded into the single note rather than repeated.
- Playground keeps one `SIMULATION` chip on the toolbar and one on the visual panel (the harness
  pins a chip on each surface); the stage/step evidence stays behind the existing `<details>`.
- Replay keeps one `RECORDED RUN · NOT LIVE` banner and one lead sentence.
