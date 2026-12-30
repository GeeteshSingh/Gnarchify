# Phase 2A — Lighthouse mobile performance on `/` (2026-12-29)

## Why

The Phase 2A review found Lighthouse mobile performance at 50 on `/` against the agreed ≥ 90
gate (V1 on the same host measured 70–76). The gate was not deferred to Phase 2D; the landing
bundle was reduced and re-measured here.

## Command

```
cd frontend && npm run build
python3 -m http.server 8487 --bind 127.0.0.1 --directory frontend/dist
~/.capy/work/lighthouse/node_modules/.bin/lighthouse http://127.0.0.1:8487/ \
  --only-categories=performance,accessibility,best-practices,seo \
  --form-factor=mobile --screenEmulation.mobile --throttling-method=simulate \
  --chrome-flags="--headless=new --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader" \
  --output=json --output-path=/tmp/lh-final-<n>.json --quiet      # n = 1, 2, 3
```

Host: opstree-Latitude-3410 (Linux x86_64, software GL / SwiftShader, no hardware WebGL).
Versions: Lighthouse 12.8.2, Google Chrome 159.0.8154.58, Node v22.23.1, Vite 7.3.8.
Simulated throttling (Lighthouse default mobile: slow 4G, 4× CPU slowdown), 412 × 823 viewport.

## Results (three consecutive runs, same dist)

| run | performance | accessibility | best practices | SEO | FCP | LCP | TBT | CLS | Speed Index |
|-----|-------------|---------------|----------------|-----|-----|-----|-----|-----|-------------|
| 1 | **98** | 100 | 100 | 100 | 1.65 s | 1.65 s | 122 ms | 0.0006 | 1.65 s |
| 2 | **100** | 100 | 100 | 100 | 1.50 s | 1.50 s | 47 ms | 0.0006 | 1.53 s |
| 3 | **98** | 100 | 100 | 100 | 1.65 s | 1.65 s | 96 ms | 0.0006 | 1.65 s |

Total page weight 419 KiB; CLS 0.001 in every run. Gate: ≥ 90 mobile performance — met.

## What changed (all measured above)

1. **Route splitting** — non-landing routes (`Overview, Pipeline, Alerts, Sources, Explore, Home,
   Quarantine, Quality, Consumer, SourceDetail, Onboarding, Playground`) and the whole V1 workspace
   shell (`frontend/src/workspace-app.tsx`, 40.1 kB) are lazy chunks; V1 `style.css` (69.4 kB) is
   loaded on demand for V1 routes only, behind a loading gate.
2. **Bundle** — initial JS 293.5 kB raw / 89.4 kB gzip (was a single ~1.1 MB V1+2A chunk);
   initial CSS 47.3 kB raw / 8.55 kB gzip; the stage renderer is a 16.0 kB lazy chunk.
3. **Fonts** — Bricolage Grotesque and Geist Mono subset with fontTools to the 121 characters the
   Flume surfaces use: 77.8 kB → 48.8 kB and 23.1 kB → 12.8 kB (woff2, OFL text kept beside them).
4. **First-paint shell** — `frontend/index.html` carries the landing hero markup (three layout
   variants selected by the same 640 px / 1100 px breakpoints, copy identical to `Landing.tsx`) so
   the h1, lead and CTAs paint at HTML+CSS arrival. React replaces it on mount; the script also
   applies the stored theme before first paint and drops the shell on any non-landing hash so V1
   routes are unaffected. Verified: `#fl-cover` is gone after mount; `#playground`, `#home`,
   `#pipeline`, `#onboarding`, `#replay` render with no console errors.
5. **Scene cost** — the animation loop runs at ~12 fps and starts after load.
6. **CSS specificity defect found while verifying** — `.fl-page button`/`.fl-page a` resets beat the
   `.fl-btn` rules, so the landing CTAs rendered as plain text (visible in the Phase 2A shots).
   Reset selectors now use `:where()`, so `.fl-btn--primary`/`--ghost` style as designed.

## Regression checks after the change

- `npm test` — 202/202 pass.
- `node frontend/scripts/phase2a-harness.mjs` — 81/81 checks pass (both themes, desktop/tablet/mobile,
  axe 0, painted contrast, CLS 0, overflow, context loss, Pebble 40 px, onboarding 0 `/api` calls).
- V1 route smoke via CDP: `#playground`, `#home`, `#pipeline`, `#onboarding`, `#replay` render their
  own content with no console errors.

## Limitations

- Measurement is on this laptop with software GL; the Lighthouse simulation is the same harness used
  for the V1 baseline, so the comparison is like for like.
- The static shell is landing-only; `/` is the surface the gate covers. If a deep link is opened
  with a hash, the shell is removed before first paint and the route renders as before.
