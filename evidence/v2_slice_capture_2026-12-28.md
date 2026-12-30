# V2 vertical slice — captures, axe, overflow, paint and robustness (GNAR-82, 2026-12-28, revision 2)

Command: `node renders/v2-slice/capture.mjs` (worktree root) on `opstree-Latitude-3410` (Linux x86_64),
headless Google Chrome with SwiftShader (`--use-gl=angle --use-angle=swiftshader`), axe-core 4.10.2
(`~/.capy/work/gnar82-tools`), Pillow for the pixel-region check (`check-region.py`).

Matrix: 13 cases (`landing`, `landing-failure`, `landing-nogl`, `pipeline`, `pipeline-failure`,
`pipeline-nogl`, `onboarding`, `workspace`, `lens`, `lens-nogl`, `lens-sheet`, `compare`, `index`) ×
2 themes (Chalk / Nightwater) × 3 viewports (1440×900, 768×1024, 390×844) = **78 full-page captures**.

Result of the recorded run: **78 captures · 0 findings** — axe violations 0, horizontal overflow 0 px,
console errors 0, and the pixel-coverage assertion passed on every canvas region:

- landing canvas region: 0.074–0.161 non-background fraction (WebGL and `nogl=1` 2D fallback alike);
- pipeline canvas region: 0.083–0.199;
- lens orb region: 0.33 (WebGL) and >0.05 (SVG fallback);
- lens-sheet face region: 0.14–0.16.

**Robustness checks (14/14 pass, both themes):**

| Check | Result (light / dark) |
|---|---|
| playback changes pixels (signature differs 500 ms apart) | pass / pass |
| four theme toggles keep the scene painted | pass / pass |
| window resize keeps the scene painted (1440→1180) | pass / pass |
| real `WEBGL_lose_context.loseContext()` → backend becomes `2d`, coverage stays painted | 0.073 / 0.073 |
| scenario counts identical before and after the switch, fallback keeps animating | pass / pass |
| client-side navigation (landing link → pipeline lab) paints | pass / pass |

Raw per-capture rows (axe rule ids, overflow px, paint fraction, shot path) and the robustness list:
`evidence/v2_slice_capture_2026-12-28.json`.

Screenshots: `renders/v2-slice/shots/<name>-<theme>-<width>.png` (full page).

Run history (kept honest): an earlier pass had `heading-order` and a duplicate nav landmark; a later pass
had `lens` light contrast and the context-loss checks failing because the Canvas 2D swap kept the old
canvas size — fixed in `assets/flume.js` (`this.w/h/dpr` reset on swap) and re-run clean. The contrast
finding was a capture-timing artefact of the 180 ms page entrance; the harness now freezes transitions
before axe and screenshots.
