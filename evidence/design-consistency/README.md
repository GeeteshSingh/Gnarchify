# Design-consistency evidence (GNAR-59)

Everything here was produced by commands run in this worktree. Reproduction commands are in each
file and in `reports/GNAR-59.md`.

| File | What it is |
|---|---|
| `before/` | Live-build (`08f3115`) captures proving each defect: `live-badge-overlap.png`, `live-replay-tooltip.png`, `live-workspace-setup.png`, `live-landing.png` |
| `after-landing-degraded.png` | Landing Clean stage with both the event and degraded badges shown, stacked and legible |
| `after-sidebar.png` | Workspace Sources route with the sidebar column painted to the full content height |
| `contact-light-1440.png` | Contact sheet, 1440×900 light: landing, playground, checker, replay, workspace local-setup |
| `contact-dark-1440.png` | Contact sheet, 1440×900 dark |
| `contact-light-390.png` | Contact sheet, 390×844 light |
| `design-consistency.json` | Harness output: parity table, collision matrix, tooltip and sidebar results, all assertions |
| `before-after.md` | Per-defect before/after measurements and screenshots |
| `leakage-audit.md` | Dev-environment leakage audit table (bundle + DOM) and what changed |
| `clean-checkout-setup.log` | Transcript of the rendered setup commands on a fresh copy of the repo, stack coming up |
| `session-light.webm` | Continuous real-time recording of a full pointer session, light→dark |
| `theme-and-lighthouse.md` | Theme-reality measurements and Lighthouse scores |
| `lighthouse-*.json` | Raw Lighthouse reports (landing/playground, mobile/desktop) |

## Harnesses added / extended

- `frontend/scripts/design-consistency-harness.mjs` — bounding-box parity, badge collision,
  tooltip/banner stacking, sidebar coverage. Wired into `frontend/scripts/gate-release.sh`.
- `frontend/scripts/design-contact-sheet.mjs` — composes the contact sheets.
- `frontend/scripts/design-recording.mjs` — the continuous recording with a visible cursor.
- `frontend/scripts/design-sheet-verify.mjs` — fails if the light and dark sheets are not materially different.

## Reproduce

```sh
cd frontend && npm ci && npm run build
npx vite preview --host 127.0.0.1 --port 5299 --strictPort &   # no API → workspace local-setup
google-chrome --headless=new --remote-debugging-port=9451 --user-data-dir=/tmp/c59 about:blank &
LIVELENS_FRONTEND_PORT=5299 CDP_PORT=9451 node scripts/design-consistency-harness.mjs
LIVELENS_FRONTEND_PORT=5299 CDP_PORT=9451 node scripts/design-contact-sheet.mjs --theme light --width 1440 --height 900 --out ../evidence/design-consistency/contact-light-1440.png
LIVELENS_FRONTEND_PORT=5299 CDP_PORT=9451 node scripts/design-recording.mjs --out ../evidence/design-consistency/session-light.webm
```
