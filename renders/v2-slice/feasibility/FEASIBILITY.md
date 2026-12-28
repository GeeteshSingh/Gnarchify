# Production feasibility — measured, 2026-12-28

Question: for V2, what renders the channel and the Lens companion — Three.js + React Three Fiber, Three.js +
GLTFLoader with a local GLB, light hand-written WebGL, Canvas 2D, or SVG/CSS-3D?

Method: `node renders/v2-slice/feasibility/measure.mjs` on `opstree-Latitude-3410` (Linux x86_64), headless
Google Chrome 159 with SwiftShader (`--use-gl=angle --use-angle=swiftshader`), 1440×900, device scale 1.
Bundles are minified ESM built with esbuild from `three@0.188`, `@react-three/fiber@9.8`, `react@19.2` (scratch
directory `~/.capy/work/gnar77-spike`). gzip is zlib default. *First frame* is `performance.now()` measured from
navigation start to the first drawn frame, median of 3 runs. *Frame* is the average `requestAnimationFrame`
interval over 30 frames, median of 3. Raw values: `results.json`; spike sources: this directory.

| Approach | Bundle raw | gzip | First frame (median) | 30-frame avg | Real lighting / depth |
|---|---:|---:|---:|---:|---|
| Three.js + React Three Fiber (one lit mesh) | 1,144,039 B | **315.7 kB** | 145 ms | n/r | yes (PBR materials, shadows) |
| Three.js + GLTFLoader + local GLB (832 B asset) | 632,532 B | **160.1 kB** | 279 ms | 30.6 ms | yes (needs an authored asset) |
| **Light WebGL orb (this slice, `assets/lens-gl.js`)** | 11,932 B | **4.3 kB** | 151 ms | n/r* | yes — raymarched SDF: ceramic, brass, glass, refraction, studio env |
| **Light WebGL channel (this slice, `assets/flume.js`)** | 21,342 B | **6.6 kB** | 110 ms | 23.9 ms | yes — perspective projection, depth-scaled sprites, 3D gate rings |
| Canvas 2D orb (`spike-canvas-orb.js`) | 1,864 B | 0.7 kB | **0.3 ms** | 17.2 ms | no — radial gradients only, no state-driven light |
| SVG + CSS-3D (`spike-svg.html`) | 1,059 B | 0.4 kB | 20 ms | n/a | no — static shapes, no pointer/state lighting |

\* The orb probe did not finish 30 frames inside the 900 ms capture window under SwiftShader. The same shader
draws the 380 px orb in the lens page, and the 76 px dock orb continuously on every surface; its cost is bounded
by 64 raymarch steps per pixel at ≤ 2× device pixel ratio.

Also measured in this slice (same run): two self-hosted latin variable fonts, **101 kB raw** (Bricolage
Grotesque 77.8 kB, Geist Mono 23.1 kB). The whole slice (styles 39.6 kB, channel 21.3 kB, orb 11.9 kB, Lens dock
5.7 kB, UI 2.0 kB, scenario data 154.7 kB) is plain static files with **no runtime dependency and no bundler**.

## Verdict

**Ship light WebGL — no library — for both the channel and the Lens, with SVG/DOM fallbacks.**

- Three.js + R3F is 315.7 kB gzip here (1.9× the 160 kB gzip whole-V1 JS measured in Phase 1) and still needs a
  shader or asset to reach the material quality the founder asked for. It was not rejected for convenience: it
  was built, measured, and its first frame is not better than the 4.3 kB raymarcher.
- Three.js + a local GLB saves bytes against R3F but still ships the 160 kB runtime and adds an asset fetch.
- Canvas 2D is the fastest first frame but cannot do light, refraction or orientation response.
- SVG/CSS is kept exactly where it is strongest: the no-WebGL orb and the DOM rail fallback, and the still frame
  under `prefers-reduced-motion`.
- Anything heavier, if a future requirement needs a true model or scene, goes behind a lazy import and an ADR
  naming the requirement and the budget — the measurements above are the baseline.

## Limits

- Timings are headless SwiftShader (software GL), not a GPU; they compare the approaches relative to each other,
  not the device's real frame rate. The 0.3 ms Canvas 2D number is the cost of a gradient draw; the WebGL numbers
  include context creation and shader compile.
- The 30-frame probe is a coarse rAF interval, not a frame-time distribution.
- Bundle bytes are minified ESM, no tree-shaking beyond what the bundler does; real apps will differ.
