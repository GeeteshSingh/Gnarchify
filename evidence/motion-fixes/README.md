# Evidence — GNAR-66 motion, timeout and CLS corrections

Measured 2026-12-16 on `opstree-Latitude-3410` (8 vCPU, 15.7 GiB RAM, Node 22.23.1,
google-chrome 159 headless), from branch `GNAR-66-motion-fixes` (worktree
`~/.capy/work/wt-GNAR-66`). Every number below comes from a command whose output is stored here;
nothing is estimated.

## Commands run

```sh
cd frontend && npm ci && npm run build
# preview + seeded API + verified replay artifacts
LIVELENS_API_PORT=8177 LIVELENS_REPLAY_PORT=8001 LIVELENS_FRONTEND_PORT=5399 \
  npx vite preview --host 127.0.0.1 --port 5399 --strictPort
cd evidence/demo_replay_usgs_verified_2026-12-06 && python3 -m http.server 8001 --bind 127.0.0.1
LIVELENS_FRONTEND_PORT=5399 CHROME_DEVTOOLS=9447 SCREENSHOT_DIR=... \
  node scripts/motion-loading-harness.mjs
LIVELENS_API_PORT=8277 LIVELENS_FRONTEND_PORT=5477 LIVELENS_REPLAY_PORT=8101 CDP_PORT=9547 \
  WORK=... bash scripts/gate-release.sh
```

The before/after JSON (`measure-before_2026-12-16.json`, `measure-after_2026-12-16.json`) comes
from the same CDP script: `PerformanceObserver` on `layout-shift` (buffered, `hadRecentInput`
excluded), a full `Page.navigate` per case, and `getAnimations()` on `.route-content` filtered to
`route-enter` after each hash change. The harness that now asserts all three is
`frontend/scripts/motion-loading-harness.mjs`; its gate output is
`motion-loading-harness_2026-12-16.json`.

## 1. Checker route entrance

Before: `#playground → #playground/architecture` and the reverse started **0** `route-enter`
animations, because `RouteEntrance` was keyed on the parent screen `playground`; the other four
steps in the sequence started exactly one 180 ms entrance.

After: every step starts exactly one 180 ms entrance at opacity 0:

| Step | Before (animations / ms) | After |
|---|---|---|
| landing → playground | 1 / 180 | 1 / 180 |
| playground → checker | **0 / —** | **1 / 180** |
| checker → playground | **0 / —** | **1 / 180** |
| playground → landing | 1 / 180 | 1 / 180 |
| landing → home | 1 / 180 | 1 / 180 |
| home → sources | 1 / 180 | 1 / 180 |

The public header node survives the checker round trip (`headerStable: true` in the harness
JSON); the Playground's playback state lives in the same element, so it is not remounted.

## 2. Timeout classification

Before (10 s watchdog, `Fetch` hold): `.state-note.error` at 10 022 ms reading
*"Integrity verification failed — The artifacts were served, but their SHA-256 links or manifest
metadata do not match. The files may be altered or from a different run…"* — a false integrity
accusation.

After: `.state-note.error` at 9 955 ms with title **"Replay request timed out"** and message:

> The replay artifacts did not answer within 10 seconds, so nothing was loaded or verified. This
> is a timeout, not an integrity failure: no file is being reported as altered or from another
> run. Check that the artifact server is responding, then Retry. No replay data is shown.

Retry from that state recovers the recorded run (`timeoutRetry.recovered: true`). The four states
(unavailable / missing / integrity / timeout) have distinct titles and messages, asserted in
`frontend/scripts/replay-failure.test.mjs`; an aborted request is asserted never to render the
integrity wording.

## 3. Layout shift (CLS, PerformanceObserver layout-shift entries)

Two causes, fixed at the cause:

- at widths < 1024px the one-column `.layout` grid stretched the horizontal rail to share the
  layout's `min-height` while the panel loaded, then collapsed it on arrival — `<main>` moved by
  ~325px (`FOOTER.foot` source entry in the before JSON);
- the loading panel was much shorter than the content, so the footer was visible in the loading
  frame and was pushed out on arrival; Home had a second async stage (`workspace` state) whose
  panel was also short.

Fix: `.layout { align-content: start }` at narrow widths so the rail keeps its own height, plus a
`.loading-region` reserved region (100vh − 96px) around every loading/error panel —
projection, Home's workspace load, and the replay checker. The skeleton still appears only after
the 150 ms deferral; the space is reserved from the first frame.

| Route | Width | Before CLS | After CLS |
|---|---|---|---|
| replay | 390 | 0.0000 | 0.0000 |
| replay | 768 | **0.2783** | **0.0000** |
| workspace | 390 | 0.0000 | 0.0000 |
| workspace | 768 | **0.2953** | **0.0000** |
| workspace | 1363 | 0.0000 | 0.0000 |
| replay | 1440 | 0.0000 | 0.0000 |

The production acceptance measured replay 0.233 / workspace 0.247 at 390 and 0.257 / 0.279 at 768;
the local harness reproduced the 768 values at 0.278 / 0.295 and 0 at 390 on this host (the 390
difference is navigation timing, so both before numbers are recorded). After the fix every case is
0.0000, and the harness fails above 0.02. Raw entries, including `sources`, are in the two
`measure-*.json` files.

## Gate and quality

- `bash scripts/gate-release.sh` → **8/8 PASS** (`gate_summary_2026-12-16.txt`), including the
  extended motion harness; axe is 0 in the a11y step and responsive overflow is 0.
- `npm test` → 172 pass, 0 fail (includes the 8 new replay-failure assertions).
- `npx tsc --noEmit` → clean.
- Lighthouse 12.8.2 (installed outside the repo, `~/.capy/work/lighthouse`), built bundle served
  from `dist/` with the three verified artifacts:
  mobile performance **0.81**, accessibility **1.00**, CLS **0**;
  desktop performance **1.00**, accessibility **1.00**, CLS **0**.
  The 0.81 mobile score is this host/Chromium's ceiling, not a regression: the **unmodified
  baseline build** (`GNAR-64` dist) scored the same 0.81 with the same 3 601 ms FCP on the same
  server and Chrome (`lighthouse_baseline_build_2026-12-16.json`); the historical 0.95 came from a
  different Chromium (Playwright). TBT is lower (43 ms vs 45 ms) and CLS is 0 vs 0.026.

## Not run

- A physical-device replay of the deployed `livelens.pages.dev` build: no deploy was made (the
  brief says do not deploy). The before numbers were reproduced on the same commit `e24851e` in a
  local worktree instead.
- Lighthouse at 390/768 with the mobile *layout* preset: Lighthouse's own mobile preset uses
  412×823; the CLS evidence at exactly 390 and 768 is the CDP layout-shift measurement above.
