# V2 vertical slice — measured 3D feasibility (GNAR-82, 2026-12-28)

Command: `node renders/v2-slice/feasibility/measure.mjs` on `opstree-Latitude-3410`, headless Google
Chrome with SwiftShader, 1440×900. Bundles minified ESM via esbuild from `three@0.188`,
`@react-three/fiber@9.8`, `react@19.2`. First frame = `performance.now()` from navigation start,
median of 3 runs. Raw: `evidence/v2_slice_feasibility_2026-12-28.json`.

| Approach | raw B | gzip B | first frame median ms |
|---|---:|---:|---:|
| Three.js + React Three Fiber | 1,144,039 | 315,671 | 145.3 |
| Three.js + GLTFLoader + local GLB (832 B) | 632,532 | 160,113 | 279.1 |
| Light WebGL orb (`assets/lens-gl.js`) | 11,932 | 4,280 | 151.2 |
| Light WebGL channel (`assets/flume.js`) | 21,342 | 6,617 | 109.6 |
| Canvas 2D orb spike | 1,864 | 731 | 0.3 |
| SVG + CSS 3D spike | 1,059 | 381 | 19.6 |

Verdict: light hand-written WebGL for the channel and the Lens, SVG/DOM fallback for no-WebGL and
reduced motion. Limits: SwiftShader timings, not GPU; the orb probe did not complete 30 frames in
the 900 ms window under SwiftShader (`frameMs: null`). Full write-up:
`renders/v2-slice/feasibility/FEASIBILITY.md`.
