# Data in Motion directions — verification evidence (GNAR-81, 2026-12-28)

Hardware: `opstree-Latitude-3410`, Linux 6.8.0-155-generic x86_64, Node v22.23.1, Python 3.12.3.
Chromium: `~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`.
Axe-core: `~/.capy/work/lighthouse/node_modules/axe-core/axe.min.js`.
Working tree: `/home/geeteshsingh/.capy/worktrees/jam_01MAXZB9PH4231ZJAPQQXHAVQB`,
branch `GNAR-81-v2-directions` created from `origin/v2` (`57b506c`).

## Commands run

```
node renders/v2-directions/capture.mjs
node renders/v2-directions/smoke.mjs
node renders/v2-directions/spike/measure.mjs
```

## Capture and accessibility checks

Raw output: `evidence/v2_directions_capture_2026-12-28.json` (copy of
`renders/v2-directions/capture-result.json`).

- Pages captured: 16 (3 directions × 5 pages: `landing`, `lens`, `pipeline-lab`, `architecture`, `index`;
  plus the comparison gallery `index.html`).
- Matrix: 2 themes × 2 viewports (1440×900 and 390×844) = **64 screenshots** stored with the concepts under
  `renders/v2-directions/<direction>/shots/` and `renders/v2-directions/shots/`. Each filename encodes the
  direction, page, theme and viewport width, e.g. `tidal-landing-light-1440.png`.
- Oversized horizontal overflow (`document.documentElement.scrollWidth - window.innerWidth`): **0 pages over 0**
  (desktop reports -15 because of the scrollbar; mobile 0).
- axe with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, `best-practice`: **0 violations across all
  64 captures** (`axe_bad = 0`).
- Screenshots were also read visually (gallery, all three landings desktop/mobile, Lens pages, Pipeline
  Laboratory pages) and the resulting fixes are listed in `docs/V2_DIRECTION_DATA_IN_MOTION.md` §10.3.

Captured pages and recordings:

```
tidal:  landing, lens, pipeline-lab, architecture, index
prism:  landing, lens, pipeline-lab, architecture, index
transit: landing, lens, pipeline-lab, architecture, index
gallery: index
```

## Functional smoke checks

Raw output: `evidence/v2_directions_smoke_2026-12-28.json`. 15/15 passed:

- Tidal landing: failure button switches Collect to `failed` and the watershed to degraded; selecting Store
  updates the explanation.
- Prism Pipeline Lab: starts at quarantine step 1; rejected rows are withheld until the engine processes them;
  Next step reaches "Silver quarantines six rows" with accepted 14 / quarantined 6; Clean is `degraded`; switching
  scenario resets to step 1.
- Transit Lens: Warning state shows the real ARCH-004 copy; Failure state updates the companion geometry.
- Tidal Architecture: no failure-shaped ARCH-007 title exists in the DOM; selecting Processor highlights the
  linked ARCH-001 finding and sets the companion state to warning.
- No external network requests were made by any smoke page.

## 3D companion spike measurements

Raw output: `evidence/v2_directions_spike_2026-12-28.json` (copy of
`renders/v2-directions/spike/measure-result.json`). The spike scripts are lazy-loaded on a separate page only and
are not included in any direction page.

| Script | Raw | gzip | First in-page frame | Fallback run |
|---|---:|---:|---|---|
| `spike/companion-canvas.js` | 3,021 B | 1,197 B | 0.8–7.0 ms | SVG fallback when 2D context is null |
| `spike/companion-webgl.js` | 2,363 B | 1,151 B | 0.2–1.7 ms (SwiftShader) | SVG fallback rendered in 163.3 ms with `--disable-webgl --disable-webgl2` |
| Shipped companions | 0 B JS | 0 B JS | inline SVG + CSS | native fallback; reduced motion honoured |

- 4G throttling was 150 ms latency, 200 kbps down / 100 kbps up via CDP; the WebGL and Canvas 2D scripts still
  produced their first frame after load (0.2–2.8 ms in-page).
- `prefers-reduced-motion: reduce` stops the animation loop in both spike scripts and removes CSS animation in
  all direction pages.
- The Phase 1 Three.js + R3F lazy chunk (254.35 kB gzip) is not used.

## Files added by this cycle

- `renders/v2-directions/index.html` — comparison gallery.
- `renders/v2-directions/tidal/`, `prism/`, `transit/` — each direction's 5 concept pages, stylesheet and shots.
- `renders/v2-directions/assets/data.js` — generated from the real `buildScenario()` output on 2026-12-28.
- `renders/v2-directions/assets/engine.js`, `assets/fonts/` — shared prototype engine and fonts.
- `renders/v2-directions/spike/` — lazy 3D companion spike and measurement script.
- `renders/v2-directions/capture.mjs`, `smoke.mjs` — verification harnesses.
- `docs/V2_DIRECTION_DATA_IN_MOTION.md`, updated `docs/V2_SKILLS.md`.
- No product code, route, engine, token or API contract was changed.
