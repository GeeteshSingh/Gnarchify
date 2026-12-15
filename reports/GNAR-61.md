# GNAR-61 — Residual polish: disclosures, deep-link rail, 60fps recording, public header

## Outcome
Branch `GNAR-61-polish-residuals`, PR #55. Final integrated commit `c9e99aa`.

### 1. One simulation disclosure per screen
| Screen | Route | Before | After | Kept | Removed |
|---|---|---|---|---|---|
| Landing | `#` | 2 | 1 | Hero `SIMULATION · illustrative` chip + "Simulated walkthrough…" paragraph (read before any interaction, qualifies the page) | `SIMULATION` corner badge on the Pipeline demonstration panel |
| Playground | `#playground` | 3 | 1 | Header `SIMULATION · deterministic scenario` chip; provenance body retained once | Stage-head panel badge; About-summary `SIMULATION` tag |
| Checker | `#playground/architecture` | 1 | 1 | Its single Architecture-panel marker (only disclosure on that screen) | — |

`#replay` recorded-run provenance (real USGS run, 2026-12-06, not live) untouched.
Counts in `evidence/polish-residuals/marker-counts.json`; before/after screenshots at
1440/390 light in the same folder.

### 2. Deep-link active rail tab (≤1023px)
`WorkspaceNav` scrolls the `aria-current="page"` tab fully inside the horizontal rail on
mount/route change via computed, clamped `scrollLeft` (instant; re-aligned on rAF,
`fonts.ready`, `load`, and a `ResizeObserver` for the late scrollbar-width change). Desktop
no-op. `responsive-harness.mjs` asserts 11 workspace routes × 390/768 all leave the active
tab fully inside the rail (22/22 pass).

### A. ≥30 fps continuous recording
`frontend/scripts/capture-motion-recording.mjs` rewritten. Capture route: `Page.startScreencast`
(jpeg) with an rAF-driven **visible cursor overlay** and immediate frame ack — the cursor's
per-vsync paint drives capture cadence (no screenshot loop, no wall-clock cadence). Encoding
builds a constant-**60 fps** presentation timeline from frame `metadata.timestamp` (frames held,
never interpolated), so playback is real time.

Measured (CDP frame timestamps), `evidence/polish-residuals/capture-stats.json`:
- Source capture: **1788 frames / 34.86 s = 51.3 fps average**, mean interval **19.5 ms**,
  min 7.1 ms, **96.0 %** of all intervals < 33 ms.
- Container: `ffmpeg -i` → **`60 fps, 60 tbr`**, duration **34.82 s**; encoder wrote **2089**
  frames at 60 fps (uniform 16.667 ms presentation deltas).

Per-segment capture (fps / max interval / mean / %<33ms) in `recording-verification.md`.
Continuous-interaction segments hit **60.2–60.8 fps with 100 % of intervals < 33 ms**
(step, step again, scrub, stage selection). Route/panel-transition segments show occasional
single-frame compositor stalls (max 45–132 ms) at 44–52 fps average — reported honestly, not
hidden. Ends on the theme change. File:
`evidence/polish-residuals/session-1440-light.webm`.

Note: the stripped Playwright ffmpeg on this host has no `showinfo`/`null`/`yuv4mpeg` muxers,
so per-frame pts cannot be extracted *from the container* here; container `tbr 60` + the
encoder's 2089-frame count establish constant 60 fps. Source-capture intervals are measured
from Chrome's own frame metadata.

### B. Public header remount
`PublicShell` lifted into `App()` so one instance spans landing ↔ playground (per-route
wrappers removed). No routing rewrite, no new dependency, no behaviour change beyond keeping
the header node alive. `landing-harness.mjs` marks `.public-bar`, navigates SPA
landing → playground → landing and requires `sameBar=true` (passes). Focus/scroll unchanged;
geometry 0 px vs main `196d699` (header 64, logo 119.5×28.6, gutter 32, button 36, panel pad 16).

### C. Harness robustness
- `workspace-hierarchy-harness.mjs`: bounded poll for the async `#home` projection before
  probing (was a fixed 1.5 s wait that flaked on CI as "missing priority item now"); no
  assertion relaxed.
- `responsive-harness.mjs`: bounded poll for the rail shell before the deep-link probe.
- `playground-harness.mjs`: bounded wait for the motion markers before reading animation names.

## PR
- PR **#55** — https://github.com/GeeteshSingh/Gnarchify/pull/55
- Final head SHA **a8e997a87adba522670c96d33f5a16be624b160c** — CI run **49583312155** (all 4 jobs success; RELEASE_GATE PASSED)
- Integrated code commit **c9e99aa01b6b20a43f11b14be17bb697896fa2af** — CI run **49581632093** (green, same gate table)
- Not merged, not deployed.

## Verification
- `npm test`: 160/160. `tsc --noEmit` + `vite build`: clean. axe 0.
- RELEASE_GATE (CI, runs 49581632093 / 49583312155) — **PASSED**, all 7 harnesses:
  ```
  PASS  capture identity            (landing-harness.mjs)
  PASS  playground scenarios        (playground-harness.mjs)
  PASS  checker rules              (architecture-harness.mjs)
  PASS  responsive overflow/panes  (responsive-harness.mjs)   incl. 22 rail deep-link checks
  PASS  workspace hierarchy        (workspace-hierarchy-harness.mjs)
  PASS  accessibility and contrast (a11y-check.mjs)
  PASS  design-system parity       (design-consistency-harness.mjs)
  ```
- Local `gate-release.sh` logs kept at `evidence/polish-residuals/gate-release*.log`.

## Needs
Founder approves deployment; Captain merges. PR is open.

## Cost
$0. No new dependency.

## Lesson
Chrome only emits screencast frames when the page paints, so a still UI caps capture near
10 fps; a real rAF-animated cursor overlay raises it to ~55–60 fps without a screenshot loop.
Muxing a CFR 60 timeline from `metadata.timestamp` (holding frames) keeps playback real-time.
