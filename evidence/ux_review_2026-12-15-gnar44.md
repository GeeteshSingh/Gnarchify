# UX review — landing hero, playground dominance, stage movement (GNAR-44, 2026-12-15)

Host `opstree-Latitude-3410`. The public bundle was built once with `npm run build` and served with
`vite preview` on `127.0.0.1` (vite dev is unusable on this host: inotify EMFILE). Headless Chrome
154 drove the pages over CDP. No backend, no external request, no paid service.

## Commands actually run

```
cd frontend && npm test          # 146 tests, 146 pass, 0 fail
cd frontend && npm run build     # tsc --noEmit + vite build, exit 0
SCREENSHOT_DIR=evidence/ux_review_2026-12-15-gnar44 \
  LIVELENS_FRONTEND_PORT=5274 CDP_PORT=9574 \
  bash frontend/scripts/run-ux-review-2026-12-15.sh   # exit 0
LIVELENS_FRONTEND_PORT=5273 CHROME_DEVTOOLS=9573 \
  SCREENSHOT_DIR=evidence/harness-gnar44 \
  node frontend/scripts/playground-harness.mjs        # exit 0
```

## What the harness now asserts (extended, not weakened)

- Route identity: every capture carries one `h1` and a `data-route`; capture ids unique across
  route + state + viewport + theme; no two captures share bytes. 44 state captures plus the
  original P0 captures, all 44 unique ids, all 44 unique bytes.
- First-viewport fit at 1440×900 with `scrollY === 0`: title, lead, scenario/source selectors,
  the single playback control, the step scrubber, speed control, the five-stage flow, the selected
  stage panel and the status line are all fully inside the viewport.
- Playback through the real controls (single toggle): reset → Play at index 0; Step → Resume at
  index 1; play → Pause icon/label; pause → Resume; resume → Pause; speed 2× presses; scrubber to
  index 3 lands on index 3 and announces "Step 4 of 7"; scrubber to the last index reads Restart.
  A one-shot record tick is marked only on the stage whose count changed.
- Step transitions, stage-level state preservation: `source-failure` still shows exactly one red
  (Collect) and four amber dependants, never all-red.
- Mobile first-control offset at 390×844: playground toggle top 224px; landing primary CTA top
  253px — both well inside the 844px viewport.
- Horizontal overflow: none on landing or playground at 1440 and 390.
- axe (wcag2a/2aa/21a/21aa/22aa): 0 violations on landing, playground and checker at 1440 and 390,
  light and dark. Painted-surface contrast: 0 failures in all 12 combinations (51, 122 and 377
  text nodes measured per route).

## Files

- `evidence/ux_review_2026-12-15-gnar44/assertions.md` — the harness report (route identity,
  first-viewport fit, playback assertions, mobile offsets, overflow, failure propagation, a11y).
- `evidence/ux_review_2026-12-15-gnar44/assertions.json` — the same as machine-readable data.
- `evidence/ux_review_2026-12-15-gnar44/landing-{playing,paused,stepped,degraded}-{1440,390}-{light,dark}.png`
  — landing in every playback state, both themes, both viewports.
- `evidence/ux_review_2026-12-15-gnar44/playground-{playing,paused,resumed,stepped,scrubbed}-{1440,390}-{light,dark}.png`
  — playground in every playback state, both themes, both viewports.
- `evidence/ux_review_2026-12-15-gnar44/a11y-{landing,playground,checker}-{1440,390}-light.png`
  — the accessibility audit frames.
- `evidence/harness-gnar44/playground-harness-transcript.json` — four scenarios walked step by
  step, keyboard operation of the toggle/scrubber/secondary toolbar, reduced-motion is a no-op for
  the record tick, 0 backend requests.

## Not run

- `frontend/scripts/landing-harness.mjs` still fails on a stale workspace-title assertion
  (`Overview` now renders "Activity and analytics", the harness expects "Activity overview").
  That is a workspace-owner change outside this brief; every landing assertion before that line
  passed. Not edited to avoid touching another owner's expected text.
