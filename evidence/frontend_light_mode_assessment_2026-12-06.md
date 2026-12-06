# Light-mode assessment (not implemented)

The supplied redesign includes desktop and mobile light mockups. They were treated as design
intent, but only the dark variant was implemented. This file states exactly what light mode needs
and why it was not done in this thread.

## What the light inputs contain (measured, not viewed)

Pixel statistics from `Overview · desktop · light.png` (2880x2560, 2x): page background `#fcfcfc`,
card fill `#f4f4f8`, panel borders and hatching in the `#e8e8e8`–`#ecf0f4` range, secondary text
`#586070`. Card geometry is identical to the dark file (1088 CSS content column, 536+16+536 pair,
696+32+360 main row), so the redesign is one layout with two palettes, not two layouts.

## Why it is a scope addition

- `design-system/tokens.json` holds one theme; `tokens.css` is generated from it and
  `MASTER.md` §1 fixes "one theme (dark)". `MASTER.md` invariant 8 forbids raw hex in components,
  so a light palette cannot be inlined in the frontend.
- `docs/MASTER_SPEC.md` V1 lists "multiple themes" as out of scope; adding one needs an ADR naming
  the requirement (CREW.md scope rule).

## What implementing it requires

1. Design owner (GNAR-7): split `color.*` into per-theme groups in `tokens.json`, extend
   `scripts/build_tokens.py` to emit `[data-theme="light"]` overrides, and add a light
   surface/ink/rule/state palette derived from the mockup values above.
2. Contrast evidence: every asserted pair in `scripts/design_check.py` re-measured for the light
   background set, at ≥4.5:1 text and ≥3:1 non-text. The six operational state hues
   (healthy/degraded/stale/replaying/failed/unknown) each need light fg/bg/border triples; the
   current dark triples are not readable on `#fcfcfc`.
3. Chromatic-ramp check: chart series on light backgrounds under protan/deutan/tritanopia.
4. `MASTER.md` §9 contrast table, §10 opacity tokens (`opacity.stale`, `opacity.hatch`) and the
   style tile re-rendered for the light theme; the style tile is the visual proof artifact.
5. Frontend: a theme control with persisted choice, `prefers-color-scheme` seeding, and a
   token-only implementation so no component carries a hardcoded colour.
6. Regression: axe contrast runs for both themes (the current runs report contrast as
   "incomplete" because the pages are dark-on-dark overlays axe cannot resolve).

## Status and decision

Dark: implemented and verified (`evidence/frontend_overview_redesign_2026-12-06.log`).
Light: not implemented. **Founder decision (2026-12-06): dark only; light theme is out of V1 scope
and no light tokens will be added.** The requirements above are recorded for a future gate, not as
pending work. No light-theme claim is made anywhere in the UI.
