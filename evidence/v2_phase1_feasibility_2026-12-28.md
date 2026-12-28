# V2 Phase 1 feasibility measurements — 2026-12-28

Host: `opstree-Latitude-3410` (paired device), Linux x86_64, worktree of `main` `6eae4d4` at
`~/.capy/worktrees/jam_01MAXWYTA66DF3BSN8KYAK8KMV/repo`, branch `GNAR-77-v2-phase1`.
Tooling: Node 24, npm 12.0.2, Vite 7.3.8, React 19.2.0, Google Chrome 159.0.8154.58 headless,
Lighthouse from `~/.capy/work/lighthouse` (outside the repo). No paid service, no deploy.

## 1. V1 baseline bundle

Command:

```
cd frontend && npm run build
```

Output:

```
dist/index.html                   1.97 kB │ gzip:   0.69 kB
dist/assets/index-CM2j00OB.css   79.32 kB │ gzip:  13.04 kB
dist/assets/index-Caz2IbSD.js   475.19 kB │ gzip: 138.98 kB
✓ built in 1.95s
```

Single JS chunk (no per-route splitting). Cold visit = 152.71 kB gzip (0.69 + 13.04 + 138.98).

## 2. Lighthouse (mobile, simulated throttling) on the local build

Served `frontend/dist` with `python3 -m http.server 5288 --bind 127.0.0.1 --directory dist`, then:

```
CHROME_PATH=/usr/bin/google-chrome ~/.capy/work/lighthouse/node_modules/.bin/lighthouse \
  http://127.0.0.1:5288/ --only-categories=performance,accessibility,best-practices,seo \
  --form-factor=mobile --screenEmulation.mobile --throttling-method=simulate \
  --chrome-flags="--headless=new --no-sandbox --disable-dev-shm-usage"
```

| Run | Performance | Accessibility | Best practices | SEO | FCP | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| 1 | 75 | 100 | 100 | 100 | 3.7 s | 3.9 s | 0 | 240 ms |
| 2 | 76 | 100 | — | — | 3.7 s | 3.8 s | 0 | 250 ms |
| 3 | 70 | 100 | — | — | 3.7 s | 3.9 s | 0 | 380 ms |

The earlier reported live-host numbers (mobile 93–98) were measured on a different host/network;
this local throttled run is the like-for-like baseline for V2 comparisons.

## 3. Three.js + React Three Fiber spike (not in the repo)

Directory: `~/.capy/work/gnar77-spike` (throwaway; not committed). Installed with npm:
`three@0.188.0`, `@react-three/fiber@9.8.2`, `react@19.2.0`, `react-dom@19.2.0`, `vite@7.3.8`.

Licences read from the installed packages:
- `three`: `package.json` `"license": "MIT"` and `node_modules/three/LICENSE` present.
- `@react-three/fiber`: `package.json` `"license": "MIT"`.

`npx vite build` output:

```
dist/index.html                   0.26 kB │ gzip:   0.20 kB
dist/assets/index-tdkSaOIl.js   194.38 kB │ gzip:  61.20 kB
dist/assets/Scene-CuaHwnNY.js   947.40 kB │ gzip: 254.35 kB
```

`Scene` is the dynamically imported chunk (`import('./Scene.js')` after mount) holding three + R3F.

Headless Chrome CDP measurements (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
--enable-webgl --ignore-gpu-blocklist`), 390×844 mobile emulation, 1.6 Mbps / 150 ms RTT throttle:

- Run 1 (cold, fresh profile): the canvas had not mounted within 5 s (`canvas: false`).
- Run 2 (chunk cached, throttled): first WebGL frame 661.9 ms after navigation.
- Run 3 (chunk cached, throttled): first WebGL frame 192.2 ms.
- Warm, unthrottled: first WebGL frame 39.2 ms.
- No-WebGL Chrome (`--disable-gpu`, `getContext('webgl')` returns null): the fallback DOM rendered in
  8.3–11.6 ms unthrottled and ~160.9–186.5 ms throttled — fallback path verified.
- Reduced motion was implemented as `frameloop: "demand"` when
  `matchMedia('(prefers-reduced-motion: reduce)')` matches; no autonomous animation was present.
- Loading strategy verified: the scene is a separate lazy chunk, absent from the initial load.

Verdict: technically compatible, too heavy for the V2 Lighthouse bar. V2 ships procedural 2.5D.

## 4. Node-based editor contract

`architecture-rules.v1.json` has `version: "v1"`, `updated: "2026-12-14"`, 4 thresholds, 10 rules
(`ARCH-001` … `ARCH-010`). `frontend/src/playground/checker.ts` exposes `Design` (23 fields),
`parseNumberInput` (rejects invalid numbers, never clamps), `derive`, `evaluateCondition`, `evaluate`
(returns `Report` with `findings`, `counts`, `estimates`, `limitations`), `formatRuleOutcome`.
A free-form node graph is not a contract the engine evaluates; the deliverable is a structured
interactive canvas bound to `Design` (concept 05).
