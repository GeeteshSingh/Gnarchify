# Flume — art direction targets

Art-direction review package for the V2 **Flume** direction. It is a set of rendered visual
targets, not product code: nothing in `renders/v2-slice/` was changed and nothing was merged.

Open `renders/v2-artboards/index.html` for the browsable gallery (thumbnails link to the
full-size PNGs in `renders/v2-artboards/png/`).

## The direction in one paragraph

The pipeline is an **engineered instrument in a studio**, not a diagram in a card. Five
machined mechanisms sit on one rail, each with its own silhouette and material logic, and the
system is read left to right in one pass: intake, hold, sift, read, send. Light carries state —
the objects never move or change shape. Lumen is a physical companion with a body, not an
avatar with a face: three original characters are proposed, each with a distinct silhouette and
its own expression channel.

## What each target decides

| Target | File | What it settles |
| --- | --- | --- |
| Landing, desktop, dark / light | `png/01-landing-desktop-{dark,light}.png` (1440×900) | Hero composition: type block top-left, the line as the hero band across the lower third, state chips, Lumen bubble and a 40 px companion. Light mode is a daylight studio, not a dimmed copy. |
| Landing, mobile, dark / light | `png/01-landing-mobile-{dark,light}.png` (390×844) | Type stacked first, the middle three mechanisms cropped large, chips and bubble at the base. |
| Mechanism development sheet | `png/02-mechanisms.png` (2400×1712) | All five mechanisms: geometry, material composition, function, scale, state, plus the assembled line. |
| State matrix | `png/03-states.png` (2400×2599) | Normal, backpressure, quarantine, source failure, recovery — same geometry, emission only. |
| Lumen studies | `png/04-lumen-{aperture,pebble,vessel}.png` (2400×1648) | Three original bodies; each full size, in four expressive states, and at 40 px. |
| Workspace | `png/05-workspace-{dark,light}.png` (1440×900) | The existing functional direction with composition tightened: pipeline list, live flow render, buffer chart, Lumen panel with an explicit metric scope. |
| Visual system | `png/06-visual-system.png` (1600×2085) | Type, two palettes, five materials, lighting rig, spacing, elevation, interaction states, motion. |
| Gallery | `renders/v2-artboards/index.html` | Browsable thumbnails of every target with captions. |

## The five mechanisms

1. **Collect** — three intake horns converging on one manifold. Signal glass + brass collars + graphite manifold.
2. **Store** — a buffer drum with two brass hour grooves and a signal-glass fill band around its middle.
3. **Clean** — a sieve ring with five brass bars each way, plus a reject chute with a brass lip and reject beads.
4. **Analyse** — an octahedral brass cage around a live signal-glass core, with a tilted graphite gyro ring.
5. **Deliver** — a fan of five ceramic vanes, a brass index ring, a graphite hub, and emissive tips.

All five mount to one anodised rail whose inner strip is the only continuous emissive line in the
scene; the strip carries the state colour of the mechanism above it.

## Lumen

| Body | Silhouette | Expression channel | Use |
| --- | --- | --- | --- |
| **Aperture** | brass ring on a stem — an optical instrument on a stand | iris size = attention, head tilt = gaze | explaining a specific mechanism or reading |
| **Pebble** | squat ceramic pod with a visor band | eye spacing/size = attention, antenna bead = state lamp | ambient companion beside a metric |
| **Vessel** | slender glass flask on a brass tripod with a floating collar | fluid level = context held, collar tilt = gaze | holding state across a session or replay |

Each is shown in four states (idle, listening, working, alert), full size and at 40 px.

## Visual system

- **Type** — Bricolage Grotesque for display and UI (display 62–84 / 0.95 / −0.045em),
  Geist Mono for every number, label and state token (tabular, 10.5–13 px).
- **Colour** — light “Chalk”: bg `#f1f2ee`, surface `#fbfbf9`, ink `#0b1416`, aqua `#0d7b74`,
  brass `#9c661b`, amber `#a85f0d`, red `#a92e25`. Dark “Nightwater”: bg `#0a1113`, surface
  `#121d1f`, ink `#e8f3f0`, aqua `#6fe7d0`, brass `#e7b36a`, amber `#ffb05c`, red `#ff8b7d`,
  inactive `#425c5c`.
- **Materials** — anodised graphite, satin ceramic, brushed brass, signal glass, emissive. No
  other materials; emissive parts are the only saturated colour in a scene.
- **Light** — one rig everywhere: key back-left at ~62° (casts shadows forward-right), fill
  front-right at 40% (no shadow), high-right warm rim, plus a dark-studio or daylight ambient.
- **State** — emission colour, flow-strip pulse and Lumen's iris/eyes/fluid. Nothing changes shape.
- **Motion** — state change 160 ms ease-out, flow pulse 2.4 s linear, panel entry 220 ms with a
  4 px rise, Lumen reaction 320 ms, reduced motion holds the pulse and switches fit state.

## Weakest target

The **mechanism renders** (`02`, `03`). They are a single-bounce procedural studio — SDF
ray-march, soft SDF shadows, 4-tap AO, analytic environment reflections and an additive bloom
layer composed in CSS. They carry form, grounding, material response and glow, and they read as
real shaded objects, but they do not have true occlusion, refraction through the glass, or
sub-surface detail; the brass and graphite read slightly flatter than a production render would.
The **landing composition** (`01`) is the strongest of the set because the type and layout carry
the same direction independently of renderer fidelity.

## How it was made

- `gl/mechanisms.js` — fragment shader for the five mechanisms (SDF scene, materials, state
  uniforms `uS0..uS4`, studio rig, floor, soft shadows, AO, bloom source).
- `gl/lumen.js` — fragment shader for the three Lumen bodies (`uChar`, `uState`, `uOpen`, `uLook`).
- `gl/studio.js` — a ~60-line fullscreen shader runner.
- `landing.html`, `mechanisms.html`, `states.html`, `lumen.html`, `workspace.html`, `system.html`
  — the artboard pages; type and layout in HTML/CSS, render in canvas.
- `render.mjs` — drives headless Chrome to capture every target to `png/` (SwiftShader WebGL;
  no GPU, no network, no paid assets). `node render.mjs` with a static server on
  `http://127.0.0.1:8421` re-creates all twelve PNGs in ~5 minutes.

No external fonts, images or CDNs: the two woff2 files are the same self-hosted faces the slice uses.

## Out of scope

No product code, no visual-code revisions, no implementation plan, no Phase 2 work, no change to
V1 production or to the accepted engineering checkpoint (fallback renderer, context-loss
handling, deterministic scenario engine, state preservation, regression harness, workspace
terminology).
