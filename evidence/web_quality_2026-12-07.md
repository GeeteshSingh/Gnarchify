# Web quality — DEMO_REPLAY build (AC-V3-05)

Date: 2026-12-07. Host: `opstree-Latitude-3410` (8 vCPU, 15.7 GiB RAM, Linux x86_64).
Toolchain: Node v22.23.1, Vite 7.3.8, Google Chrome 154.0.8037.57 (`--headless=new`),
axe-core 4.11.1 (pinned devDependency).

Raw probe output: [`web_quality_2026-12-07.json`](web_quality_2026-12-07.json).

## What was measured, and the one thing that was not

The build under test is the production bundle (`frontend/dist/`) served on loopback with the three
verified DEMO_REPLAY artifacts (`demo.json`, `manifest.json`, `pipeline_run.json`) at the root, so
the dashboard's relative fetches resolve exactly as in the recorded demo.

**Lighthouse: tool unavailable.** Lighthouse is not installed and is not in the pinned dependency
set. The brief forbids adding a dependency for measurement, so it was not installed. The last attempt
to run it from the local npm cache failed:

```
$ npm exec --offline --yes lighthouse@13.7.0 -- --version
npm error code ENOTCACHED
npm error request to https://registry.npmjs.org/lighthouse failed: cache mode is 'only-if-cached' but no cached response is available.
```

What this file reports instead is measured by a dependency-free probe
(`frontend/scripts/web-quality-probe.mjs`): the initial JS gzip payload, axe-core WCAG A/AA
violations, and raw Chrome performance metrics (FCP, LCP, CLS, TBT). These are **not** a Lighthouse
score and are not labelled as one.

## Initial JS gzip size — target ≤ 250 KB

From `cd frontend && npm run build` (Vite prints gzip sizes):

```
dist/index.html                   0.36 kB │ gzip:  0.26 kB
dist/assets/index-CXGVtD6Y.css   25.20 kB │ gzip:  5.03 kB
dist/assets/index-Byy3JnqX.js   256.97 kB │ gzip: 78.54 kB
```

Verbatim gzip byte count of the single initial JS chunk:

```
$ gzip -c frontend/dist/assets/index-Byy3JnqX.js | wc -c
78320
```

**Initial JS = 78,320 bytes gzip (78.54 kB) = 76.5 KiB.** One JS chunk, one CSS chunk; no other
script is requested on load (confirmed by the probe's resource timing:
`scriptRequests = [{ index-Byy3JnqX.js }]`). This is **31% of the 250 KB budget — met.** No lazy
import was needed; the payload is already small.

## Accessibility — axe-core, WCAG 2.0/2.1/2.2 A/AA

Run on the production build at two viewports, on the projection screen and the DEMO_REPLAY screen in
both light and dark appearances:

| Viewport | Screen | axe violations | passes |
|---|---|---|---|
| 1440×900 | projection | 0 | 20 |
| 1440×900 | DEMO_REPLAY light | 0 | 19 |
| 1440×900 | DEMO_REPLAY dark | 0 | 19 |
| 390×844 | projection | 0 | 21 |
| 390×844 | DEMO_REPLAY light | 0 | 19 |
| 390×844 | DEMO_REPLAY dark | 0 | 19 |

**0 axe violations in all six states.** `color-contrast` is reported by axe as *incomplete* here
(it cannot resolve painted backgrounds behind SVG); the separate painted-surface contrast probe in
`evidence/gnar19_a11y_2026-12-06.json` measures those at 5.29:1 light / 6.41:1 dark, both above the
4.5:1 AA floor. A Lighthouse accessibility score is **not available** (see above); 0 axe A/AA
violations is consistent with ≥95 but is not that number.

## Performance — raw Chrome metrics (not a Lighthouse score)

Measured with `PerformanceObserver` (`largest-contentful-paint`, `layout-shift`, `longtask`,
`paint`) injected before load, at two viewports. The mobile row is a warm second load in the same
session (the bundle and CSS are then cached), so treat it as a warm-cache case:

| Viewport | FCP | LCP | CLS | TBT | DOMContentLoaded | load |
|---|---|---|---|---|---|---|
| 1440×900 | 440 ms | 440 ms | 0.001 | 43 ms | 307 ms | 307 ms |
| 390×844 (warm) | 28 ms | 28 ms | 0 | 0 ms | 9 ms | 9 ms |

Cold desktop: first contentful paint and largest contentful paint both at 440 ms, cumulative layout
shift 0.001, total blocking time 43 ms. These sit inside Google's "good" thresholds (LCP < 2.5 s,
CLS < 0.1, TBT < 200 ms) but, again, they are raw metrics, not a Lighthouse performance score.

## Fixes

No threshold that this probe can score was missed:

- Initial JS 78.5 kB gzip ≤ 250 kB — met, no lazy import needed.
- Accessibility 0 violations across six states — no unlabelled control to fix.

Because nothing was over target, no code change was justified and none was made: **before = after**.
The only unmet measurement is the Lighthouse score itself, which is `tool unavailable` per AC-V3-05.

## Reproduce

```sh
cd frontend && npm ci && npm run build
cp ../evidence/demo_replay_usgs_verified_2026-12-06/{demo,manifest,pipeline_run}.json dist/
( cd dist && python3 -m http.server 8020 --bind 127.0.0.1 ) &
google-chrome --headless=new --no-sandbox --disable-gpu --remote-debugging-port=9339 \
  --user-data-dir=/tmp/wq_profile about:blank &
BASE=http://127.0.0.1:8020 CDP_PORT=9339 node frontend/scripts/web-quality-probe.mjs
```
