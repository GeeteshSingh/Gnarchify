# V2 Phase 1 concept renders — 2026-12-28

Seven static concept pages live in `renders/v2-concepts/` (`01-landing.html`, `02-lens.html`,
`03-onboarding.html`, `04-pipeline-lab.html`, `05-architecture-studio.html`, `06-workspace.html`,
`07-recorded-runs.html`, plus `index.html`). They read `assets/tokens.css` (generated from
`design-system/tokens.json`) and two self-hosted OFL woff2 faces copied into
`renders/v2-concepts/assets/fonts/` (Space Grotesk 24,924 B; JetBrains Mono 39,540 B).

Capture and accessibility check command:

```
CHROME=/usr/bin/google-chrome node renders/v2-concepts/capture.mjs
```

The script opens each page at 1440×900 and 390×844 in light and dark themes over headless Chrome
159, waits for fonts, measures horizontal overflow, runs axe-core (tags `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice`) and writes a PNG per case under
`renders/v2-concepts/shots/`.

Result (raw: `evidence/v2_phase1_concepts_2026-12-28.json`):

- 28 screenshots captured (7 pages × 2 themes × 2 viewports).
- axe violations: **0** in all 28 cases.
- Horizontal overflow: **0 px** in all 28 cases (document scrollWidth minus innerWidth; desktop
  reports −15 px where the scrollbar reservation is included).
- First pass found 12 axe violations (aria-required-children in 01/04, heading-order in 02); fixed
  and recaptured before recording this result.

The pages are concepts only; they are not imported by `frontend/` and add 0 bytes to the app build.
