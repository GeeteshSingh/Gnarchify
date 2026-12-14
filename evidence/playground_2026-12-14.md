# Playground verification (GNAR-35, 2026-12-14)

Host `opstree-Latitude-3410`, Linux x86_64, Chrome 154.0.8037.57 driven over CDP 9512, Vite 7.3.8
serving `127.0.0.1:5188`, no backend reachable. Branch `GNAR-35-playground`.

## Commands actually run

```
cd frontend
npx tsc --noEmit                                              # exit 0
npm run build                                                 # exit 0, 65 modules, gzip js 111.69 kB
node --experimental-strip-types --test scripts/playground.test.mjs   # 9/9 pass
LIVELENS_FRONTEND_PORT=5188 CHROME_DEVTOOLS=9512 SCREENSHOT_DIR=... \
  node scripts/playground-harness.mjs                         # exit 0
```

Raw unit output: `evidence/playground_2026-12-14/unit.log`. Full harness transcript:
`evidence/playground_2026-12-14/harness.log` and `playground-harness-transcript.json`.

## Determinism proof

`playground.test.mjs` builds every scenario twice and asserts `deepEqual`, runs the same playback
action sequence twice and compares the resulting state plus the built steps, asserts two generators
with the same seed match and different seeds diverge, and reads the engine sources to assert that
`Math.random` appears nowhere.

## Browser results

- Four scenarios walked end to end: 7, 8, 6 and 8 steps. Final states all Working.
- Source failure: Collect red at steps 4–5, four dependants amber, zero dependants red, never all-red;
  recovery back to all green.
- Quarantine: Clean amber, synthetic rows visible with reason codes, recorded rows visible with
  provenance references.
- Backlog: collect−deliver gap exceeds 100 records before draining to zero.
- SIMULATION chips: 4+ per page, zero `LIVE` text, every `data-mode` chip is `simulation`.
- Network: every request host is `127.0.0.1:5188`; no `/api` or third-party request.
- Keyboard: Play, Pause, Resume, Reset, Step, all three speeds and the scenario select were operated
  by Enter/Space/Arrow keys; a scenario change resets to step 1.
- Reduced motion: advancing class absent, `::after` animationName `none`, step still advanced 0 → 1.
- axe 0 violations and painted-surface contrast 0 failures (127 text nodes measured) in light and
  dark at 1440×900 and 390×844; no horizontal overflow.
- Screenshots: 32 step captures (light, 1440) and 16 scenario/theme/viewport full-page captures.

## Limits

The engine is a hand-authored model, not an executed pipeline; it makes no claim about real Kafka
delivery, and the recorded records are a small sample of larger captures. No performance claim is
made. The four scenarios are the complete set; no further scenario was added before validation.

Full suite and production build, same host:
- `npm test` exit 0, 103/103 tests (`evidence/playground_2026-12-14/npm_test_all.log`).
- `npm run build` exit 0, 65 modules, gzip js 111.73 kB (`evidence/playground_2026-12-14/build.log`).

## After merging main (GNAR-36 architecture checker)

`origin/main` advanced to `db4af46`, which added a Playground tabs shell and the architecture checker
at `#playground/architecture`. The branch was merged (not rebased); the shared `Playground.tsx`,
`style.css`, `package.json`, `BACKLOG.md` and `EVIDENCE.md` conflicts were resolved by keeping both
features: the default `#playground` is the scenario playback, the architecture checker keeps its tab.

Re-verified on the merged tree:

- `npm test` exit 0, 121/121 (architecture + playground suites together):
  `evidence/playground_2026-12-14/after_merge/npm_test_all.log`.
- `npm run build` exit 0: `after_merge/build.log`.
- Full harness exit 0; axe 0 and painted contrast 0 in light/dark at 1440 and 390; zero non-local
  requests. New captures and transcript are in `after_merge/`, the earlier pre-merge set stays
  untouched as a historical record.
