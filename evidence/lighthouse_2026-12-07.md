# Lighthouse — DEMO_REPLAY build (AC-V3-05)

Date: 2026-12-07. Lighthouse **12.8.2**, Chromium from Playwright, `--headless=new --no-sandbox`.
Target: built `frontend/dist/` served statically on loopback with the three verified replay artifacts
from `evidence/demo_replay_usgs_verified_2026-12-06/`.

Raw reports: [`lighthouse_mobile_2026-12-07.json`](lighthouse_mobile_2026-12-07.json),
[`lighthouse_desktop_2026-12-07.json`](lighthouse_desktop_2026-12-07.json) (unchanged copies of the
operator's runs, `finalUrl = http://127.0.0.1:8007/`, `fetchTime` 2026-12-06T19:51:36Z mobile and
19:51:52Z desktop, `throttlingMethod = simulate`, categories performance/accessibility/best-practices).

## How Lighthouse was installed (outside the repo — no repo dependency)

Lighthouse was installed into a throwaway prefix outside the repository, so `package.json` and the
lockfile are untouched and no dependency enters the project:

```sh
npm install --prefix ~/.capy/work/lighthouse lighthouse@12.8.2
```

## Commands run

Serve the build and artifacts, then run Lighthouse twice (mobile preset is the default; desktop adds
`--preset=desktop`). The Chromium path is Playwright's bundled binary.

```sh
cd frontend && npm ci && npm run build
cp ../evidence/demo_replay_usgs_verified_2026-12-06/{demo,manifest,pipeline_run}.json dist/
( cd dist && python3 -m http.server 8007 --bind 127.0.0.1 ) &

LH=~/.capy/work/lighthouse/node_modules/.bin/lighthouse
CHROME=$(node -e "console.log(require('/usr/lib/node_modules/playwright-core').chromium.executablePath())")

"$LH" http://127.0.0.1:8007/ \
  --chrome-path="$CHROME" --chrome-flags="--headless=new --no-sandbox" \
  --only-categories=performance,accessibility,best-practices \
  --output=json --output-path=evidence/lighthouse_mobile_2026-12-07.json

"$LH" http://127.0.0.1:8007/ --preset=desktop \
  --chrome-path="$CHROME" --chrome-flags="--headless=new --no-sandbox" \
  --only-categories=performance,accessibility,best-practices \
  --output=json --output-path=evidence/lighthouse_desktop_2026-12-07.json
```

## Results

| Preset | Performance | Accessibility | Best-practices | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Mobile | **95** | **100** | 96 | 2.2 s | 2.4 s | 50 ms | 0.026 |
| Desktop | **100** | **100** | 96 | 0.5 s | 0.6 s | 0 ms | 0.001 |

Both presets meet the gate: performance ≥ 90 (95 / 100) and accessibility ≥ 95 (100 / 100).

These supersede the earlier `tool unavailable` note in `web_quality_2026-12-07.md`. The dependency-free
figures in that file — initial JS **78,320 B gzip** and **0 axe-core WCAG A/AA violations** across six
states — still stand and are consistent with the Lighthouse numbers above.
