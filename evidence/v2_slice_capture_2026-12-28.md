# V2 vertical slice — captures, axe and overflow (GNAR-82, 2026-12-28)

Command: `node renders/v2-slice/capture.mjs` (from the worktree root) on `opstree-Latitude-3410`
(Linux x86_64), headless Google Chrome with SwiftShader (`--use-gl=angle --use-angle=swiftshader`),
axe-core 4.10.2 (`~/.capy/work/gnar82-tools/node_modules/axe-core/axe.min.js`).

Scope: 9 surfaces (`landing`, `landing-failure`, `pipeline`, `pipeline-failure`, `onboarding`,
`workspace`, `lens`, `compare`, `index`) × 2 themes (`light` = Chalk, `dark` = Nightwater) ×
2 viewports (1440×900, 390×844) = **36 captures**.

Result: **36 captures · 0 with findings** — axe violations 0, horizontal overflow 0 px, console
errors 0. Raw per-capture rows (including axe rule ids, overflow px, shot path):
`evidence/v2_slice_capture_2026-12-28.json`.

Screenshots: `renders/v2-slice/shots/<name>-<theme>-<width>.png`.

Run history (not hidden): the first run reported `heading-order` on panel `<h3>`s and a duplicate
nav landmark on `index`; the second and third runs fixed the heading levels and the nav label and
reported zero findings. One intermediate edit (moving the Lens dock inline on the dense pages)
was captured in the final run only.
