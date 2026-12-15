# Deployed public demo verification — livelens.pages.dev (2026-12-15)

Independent verification of the public Cloudflare Pages deployment. No product code changed; $0;
no dependency added.

- **URL:** https://livelens.pages.dev
- **Deployment:** `23de6862-abd5-4d38-ac98-7fd15fef6f79`, project `livelens`
- **Release SHA:** `b233d6f` (`main`)
- **Host:** `opstree-Latitude-3410`, Linux x86_64
- **Browser:** headless Google Chrome 154.0.8037.57 over CDP (`Page`, `Runtime`, `Network`, `Log`),
  driven directly against the public URL (no local server, no proxy, no cache rewrite).
- **Harness:** `~/.capy/work/deployed-check/verify-deployed.mjs` (scratch, not committed)
- **Raw output:** `evidence/deployed_demo_2026-12-15/assertions.json`,
  `evidence/deployed_demo_2026-12-15/requests.json`
- **Captures:** `evidence/deployed_demo_2026-12-15/01..10-*.png`

Each navigation used a distinct document URL (`/?cold=N#<route>`) so the hash routes were exercised
from a cold load rather than through an in-app click.

## Per-item result

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Landing renders headline and both CTAs | **PASS** | h1 `See the whole journey of live data.`; CTAs `Open Live Playground` (`#playground`) and `Open Engineering Workspace` (`#overview`) — `01-landing-1440.png` |
| 2 | Cold deep link to `#playground` | **PASS** | route `playground`, h1 `Pipeline playground` — `02-deeplink-playground.png` |
| 2 | Cold deep link to `#playground/architecture` | **PASS** | route `playground/architecture`, h1 `Architecture checker` — `03-deeplink-architecture.png` |
| 3 | Playback advances (toggle, step, scrub mid, scrub last) | **PASS** | Play 0→1 while playing; Step 1→2; scrub to step 3 and last step 6; toggle reads `Play`, `Pause`, `Resume`, `Restart` |
| 3 | `received = accepted + quarantined + pending` at every sampled state | **PASS** | 0 = 0+0+0; 12 = 0+0+12; 30 = 12+0+18; 45 = 30+0+15; 101 = 82+0+19 — `04..06-*.png`, `assertions.json` `playbackSnapshots` |
| 4 | A scenario failure shows one red and the rest amber | **PASS** | `source-failure` step 3: `collect=failed`, `store/clean/analyse/deliver=degraded` — `07-failure-one-red.png` |
| 5 | Checker validates and returns findings with expandable reasoning | **PASS** | 3 severity groups (2 errors, 3 warnings, 5 n/a); opening an error reveals the rule explanation, the values table used, recommended correction and assumptions — `08-checker-findings.png` |
| 6 | Replay artifacts load and verify; NOT LIVE banner | **PASS** | `/manifest.json`, `/demo.json`, `/pipeline_run.json` all 200; SHA-256 of demo and pipeline bytes equal the manifest and demo cross-hashes; `data-replay-state=ready`; banner contains `NOT LIVE`; hash `efb1faf3…` shown — `09-replay-not-live.png` |
| 7 | Mobile 390 has no horizontal overflow | **PASS** | landing, playground, checker and replay all `scrollWidth 390 = innerWidth 390` |
| 7 | Configure / Architecture / Findings tabs work by keyboard | **PASS** | focus starts on `cw-tab-config`; ArrowRight → `cw-tab-diagram` → `cw-tab-findings` (Findings panel becomes `display:block`); ArrowLeft → `cw-tab-diagram`; Home → `cw-tab-config` — `10-checker-tabs-mobile-390.png` |
| 8 | No request targets a non-pages.dev host | **PASS** | all 56 requests host `livelens.pages.dev` |
| 8 | No request hits `/api`, `/sources`, `/health`, `/ingest` or an operational path | **FAIL** | `GET https://livelens.pages.dev/api/ingest/state` issued from `#replay` (see defect) |

Overall: 23 of 24 assertions pass; item 8 fails on one path, detailed below.

## Request log summary

56 requests over the whole session; one host (`livelens.pages.dev`); every method `GET`.

| Path | Count / type |
|---|---|
| `/` (document, per navigation) | Document |
| `/assets/index-dakfTWvs.js`, `/assets/index-DTzSODIU.css` | Script / Stylesheet |
| `/favicon.ico` | Other |
| `/manifest.json`, `/demo.json`, `/pipeline_run.json` | Fetch (replay only) |
| `/api/ingest/state` | Fetch (replay only, once per replay load) |

No third-party, analytics, font, telemetry or cross-origin request appears in the log.

## Defect: the replay route probes `/api/ingest/state`

`frontend/src/main.tsx:234-252` — the `Workspace` wrapper always loads
`loadIngestState()` (`GET /api/ingest/state`) and repeats it every 15 s. `frontend/src/main.tsx:255-257`
renders the replay through that same wrapper (`route === 'replay' ? <ReplayScreens /> : …`), so
`#replay` — documented as part of the public, backend-free experience in
`docs/STATIC_DEPLOY.md` — makes one same-origin API request per 15 s.

On the static host the path is not an API: Cloudflare Pages answers it with the SPA shell
(`200 text/html`), the strict parser rejects it, and the mode chip correctly shows
`DATA MODE · unavailable`. Nothing is sent, nothing leaves `livelens.pages.dev`, and the replay
itself still verifies and renders. It still contradicts two explicit boundaries: the brief's
"none hits /api" rule and `docs/STATIC_DEPLOY.md`, which says the replay "reads three JSON
artifacts" and lists `/api/*` only under the workspace/runtime half.

Reproduce: open `https://livelens.pages.dev/#replay` with DevTools Network open; one
`/api/ingest/state` fetch appears immediately and repeats every 15 s.

## The ux-review harness failure at 390 — harness assumption, not a defect

The 390 `checker-findings` assertion is **not reproducible** against release `b233d6f`. Running the
shipped harness (`frontend/scripts/ux-review-2026-12-15.mjs`, base pointed at the deployed URL, both
widths, full axe/contrast tail) finishes with exit 0 and every checker assertion passing. The
390-only run also passes.

The underlying condition is a harness assumption: at 390 the checker is a tabbed layout and only the
active pane paints — `frontend/src/style.css:691-693` sets `.cw-grid > .cw-col { display: none }`
with `.is-active { display: block }`, and the initial pane is `config`
(`frontend/src/routes/ArchitectureChecker.tsx:151`). The harness asserts
`document.querySelectorAll('.finding-group')` on DOM presence, which ignores the `display:none`
pane, so it passes even though the 390 capture shows the Configure pane, not Findings
(`checker-findings-390x844.png`, reproduced at `/tmp/harnessfull`). The real product behaviour is
correct: one click on Findings shows the findings. This is a visibility-blind assertion and a
misleading capture, not a deployed-page defect.

## Documentation

`docs/STATIC_DEPLOY.md` (the repository's file name; the brief called it `DEPLOY_STATIC.md`) was left
unchanged: the documented build and static-serve commands do what they say. The `/api/ingest/state`
probe above is a page-behaviour defect, not a wrong command, so it is reported here rather than
silently patched into the doc.

## Commands actually run

```
git -C /home/geeteshsingh/Downloads/Gnarchify worktree add ~/.capy/work/wt-GNAR-9-deploy -b GNAR-9-deploy main
node ~/.capy/work/deployed-check/verify-deployed.mjs
node ~/.capy/work/deployed-check/when.mjs           # which route issues /api/ingest/state
node ~/.capy/work/deployed-check/tmp-harness-full.mjs  # shipped ux-review harness vs deployed URL
```

No test suite is touched; this is an external black-box verification of a deployed artifact.
