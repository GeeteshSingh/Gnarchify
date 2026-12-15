# Release gate — first recorded run on current main

Command, host, versions and raw output of the first full `npm run gate:release` run against
`origin/main` `b233d6f` merged into branch `GNAR-47-gate` (this PR's head).

## Command

```
cd frontend
WORK=$HOME/.capy/work/gnar47-gate bash scripts/gate-release.sh   # npm run gate:release
```

## Environment

| Item | Value |
| --- | --- |
| Date | 2026-12-15 |
| Host | opstree-Latitude-3410, Linux 6.8.0-151-generic, 8 cores |
| Node | v22.23.1 |
| Chrome | Google Chrome 154.0.8037.57 (headless) |
| Python | 3.12.3 (venv `~/.capy/work/venvs/livelens`) |
| Ports | API 8177, preview 5277, CDP 9447 (all loopback) |

## Result — PASSED

```
== build ==
== seed + control plane ==
== serve built bundle (vite preview) ==
== headless chrome ==
== capture identity: landing-harness.mjs ==
   PASS (27s)
== playground scenarios and playback: playground-harness.mjs ==
   PASS (39s)
== checker rules: architecture-harness.mjs ==
   PASS (7s)
== workspace hierarchy: workspace-hierarchy-harness.mjs ==
   PASS (128s)
== accessibility and contrast: a11y-check.mjs ==
   PASS (74s)

================ release gate summary ================
  PASS  capture identity  (landing-harness.mjs, 27s)
  PASS  playground scenarios and playback  (playground-harness.mjs, 39s)
  PASS  checker rules  (architecture-harness.mjs, 7s)
  PASS  workspace hierarchy  (workspace-hierarchy-harness.mjs, 128s)
  PASS  accessibility and contrast  (a11y-check.mjs, 74s)
  logs: /home/geeteshsingh/.capy/work/gnar47-gate/logs/   screenshots: /home/geeteshsingh/.capy/work/gnar47-gate/shots
=====================================================
gate: PASSED
```

Measured end-to-end wall-clock: **296 s** (~4m56s), build included, on this host. The
`workspace-hierarchy-harness.mjs` step dominates at 128 s (13 routes × 2 themes × 2 viewports with
axe + contrast per capture).

## Per-harness logs

Raw stdout of each step is stored beside this file:

- `gate.log` — the gate's own output above.
- `landing-harness.mjs.log`, `playground-harness.mjs.log`, `architecture-harness.mjs.log`,
  `workspace-hierarchy-harness.mjs.log`, `a11y-check.mjs.log` — each harness's full stdout.
- `build.log`, `api.log`, `vite.log`, `chrome.log` — the build and the three served processes.

## Harness → status → invoker

| Harness | Status on this run | Invoked by |
| --- | --- | --- |
| `landing-harness.mjs` | PASS (27 s) | gate, `run-landing-harness.sh` |
| `playground-harness.mjs` | PASS (39 s) | gate |
| `architecture-harness.mjs` | PASS (7 s) | gate |
| `workspace-hierarchy-harness.mjs` | PASS (128 s) | gate, `run-hierarchy-harness.sh` |
| `a11y-check.mjs` | PASS (74 s) | gate |

Measured on a developer host, not CI. The `release-gate` CI job runs the same script; CI timing
is not claimed here.

## Repairs this run verified

- `landing-harness.mjs` and `architecture-harness.mjs` were stale (old workspace headings, removed
  `.checker-result`); both were repaired to current DOM and pass.
- `a11y-check.mjs` was stale (Sources classification panel moved, alerts seed produces no flagged
  rows); repaired to current DOM and passes.
- `frontend/src/health.ts` raised `check.reason`/`impact.reason` parse bounds from 160→400 chars;
  before this, the seeded API's own snapshot (reason 188 chars) failed to parse and the Overview
  displayed "The health snapshot could not be read."

## CI run

The `release-gate` job ran on the first push of this branch (CI run `49502725662`): **success**,
job wall-clock **307 s** on `ubuntu-latest` (`Tests, build and audits` 64 s, `PIPELINE_REPLAY` 44 s,
`SPARK_PROFILE` 104 s all green in the same workflow). The job runs the identical
`frontend/scripts/gate-release.sh`.
