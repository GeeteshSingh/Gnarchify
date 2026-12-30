# Flume art direction — production asset pipeline and build cost

Measured on `opstree-Latitude-3410` (8 logical cores, no GPU path in headless Chrome:
`--use-angle=gl` reports “no webgl”, so all WebGL numbers below are SwiftShader/CPU).
Everything here is a measurement or an explicit estimate; estimates are labelled.

## What the targets were built with

| Piece | Source | Size |
| --- | --- | --- |
| Mechanism scene (5 SDF mechanisms, glass pass, two lighting rigs) — inline GLSL | `gl/mechanisms.js` | 18,392 B raw / **4,712 B gzip** |
| Pebble (8 states, visor, body language) — inline GLSL | `gl/lumen.js` | 9,251 B raw / **3,081 B gzip** |
| Shader runner | `gl/studio.js` | 2,198 B raw / 978 B gzip |
| Artboard HTML/CSS (not shipped to the app) | `*.html`, `artboard.css` | 3–5 KB gzip per page |

For comparison, the slice feasibility measured earlier in this project: Three.js + R3F
**315.7 KB gzip**, Three.js + GLTFLoader 160.1 KB gzip, the slice's light WebGL orb 4.3 KB gzip
and the slice's channel 6.6 KB gzip. The refined mechanism shader costs **4.7 KB gzip** — about
the same as the slice's existing 2D channel, and two orders of magnitude less than a Three.js
scene.

## Measured render cost (CPU, SwiftShader)

| Target | Pixels | Wall time (solo / pool of 3) |
| --- | --- | --- |
| Landing scene 1080×676 | 0.73 M | 131 s / 3 |
| Line wide 1800×470 | 0.85 M | 253 s / 3 |
| Mechanism portrait 640×680 | 0.44 M | 114–150 s / 3 |
| State row 1000×290 | 0.29 M | 85–100 s / 3 |
| Mobile pager 320×268 | 0.086 M | 24–54 s / 3 |
| Pebble state 380×420 | 0.16 M | 4–6 s / 3 |

Full source set: 34 stills + 10 mobile stills, **~12 min wall** at pool 3 (first batch 645 s, with
the machine also running other work). Page capture: 15 artboards in **58 s**. GPU frame time in
an app is **not measured** on this device (no hardware WebGL in headless); these numbers are
offline stills, not realtime.

## Pre-rendered asset sizes (if the app ships stills instead of a live shader)

| Asset group | Count | Total | Average |
| --- | --- | --- | --- |
| Pebble 40 px tiles | 8 | 23 KiB | 2.9 KiB |
| Pebble 380×420 states | 10 | 2.0 MiB | 203 KiB |
| Mechanism portraits 640×680 | 5 | 2.6 MiB | 529 KiB |
| Mobile pager 320×268 | 10 | 1.2 MiB | 120 KiB |
| State rows 1000×290 | 5 | 1.9 MiB | 391 KiB |
| Landing scene 1080×676 | 2 | 1.6 MiB | 799 KiB |
| Line wide 1800×470 | 1 | 1.0 MiB | 1,027 KiB |

A sprite-sheet route for Pebble alone (8 states × 40 px + 8 states × 380 px, WebP) would be in
the low hundreds of KB before compression; the 40 px tiles are 23 KiB as PNG already.

## Blender

Blender **5.3.1** is installed at `/snap/bin/blender` and works headless. Measured baseline on
this machine: factory scene, one smooth sphere + plane + one area light, Cycles CPU, 32 samples
with denoise at 640×360 → **17.5 s**. That is the floor for a trivial scene; a five-mechanism
scene with glass (transmission, multiple bounces) at 2400 px on CPU scales far beyond it, and
EEVEE needs a GL context that headless Chrome did not provide here. Blender would give better
glass and true occlusion, at the cost of authoring and maintaining a `.blend` plus a render
farm step; it is the right upgrade path if the founder wants the path-traced look, not the
right tool for a zero-cost loop on this device today.

## Recommended production pipeline

1. **Mechanisms — live shader.** Ship the 4.7 KB fragment shader behind the app's existing
   renderer abstraction (WebGL → Canvas 2D fallback). Uniforms come from the state model:
   `uS0..uS4` per mechanism, one camera per layout. No Three.js, no GLB, no textures.
2. **Pebble — live shader or sprite sheet.** The 3.1 KB shader gives any state at any size with
   zero assets; a pre-rendered sheet (8 states) is the safer fallback when WebGL is absent.
   Either way the state → (eye, aspect, look, lean, lift) table lives with the state model.
3. **Landing / workspace — HTML + CSS** as in the artboards; the artwork enters as a single
   `<canvas>` or `<img>` in a fixed-aspect frame so layout never depends on the render.
4. **Reduced motion / no-WebGL:** hold the pulse at mid-state, use the sprite sheet or the
   static still; the existing slice fallback behaviour is the pattern.

## Cost to build it for real (estimates, engineer-days)

| Work item | Estimate |
| --- | --- |
| Mechanism shader integration (uniforms from the scenario engine, canvas lifecycle, fallback to 2D/still) | 3–4 |
| Pebble shader + eight-state mapping + 40 px/full-size behaviour + reduced-motion | 2–3 |
| Landing rebuild across desktop / tablet / mobile, both themes, tied stage labels | 4–5 |
| Workspace restructure: collapsible visualisation, two charts with scope, reconciliation, simulated marking, V1 capability parity | 6–8 |
| Regression harness for renders (state matrix snapshots, pixel coverage, no-WebGL path) | 2–3 |
| **Total** | **17–23 engineer-days** |

Risks: per-pixel raymarch cost on low-end GPUs (mitigate with a render-scale cap and the still
fallback); shader portability across WebGL1 drivers (the artboards already run on SwiftShader);
and the workspace rework touching V1 flows, which the slice's parity harness must cover.
