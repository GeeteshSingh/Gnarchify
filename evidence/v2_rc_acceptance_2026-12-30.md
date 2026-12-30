# LiveLens V2 release candidate — acceptance, soak and reliability (GNAR-83, 2026-12-30)

Device: opstree-Latitude-3410 (Linux x86_64, 8 vCPU, 16 GB), Node 22.23.21, Python 3.12,
Chrome headless with SwiftShader, Docker 29.1.3. All local; nothing paid, no key, no external
service except the two public feeds named below. Branch `GNAR-83-v2-phase2a`, PR #68 → `v2`.
No merge, no tag, no deploy.

## 1. Clean install and live ingestion

Fresh virtualenv from the pinned requirements, fresh data root, fresh Kafka volume:

```bash
python3 -m venv ~/.capy/work/venvs/gnar83-clean
~/.capy/work/venvs/gnar83-clean/bin/pip install -r requirements.txt     # 23 packages
LIVELENS_PROJECT=rc2d LIVELENS_LOCAL_ROOT=$HOME/.capy/work/livelens-rc2d \
LIVELENS_API_PORT=8151 LIVELENS_KAFKA_PORT=9198 LIVELENS_SOURCE=wikimedia \
LIVELENS_USER_AGENT="LiveLens-release-candidate-check/1.0 (local verification)" \
LIVELENS_DASHBOARD=off ~/.capy/work/venvs/gnar83-clean/bin/python scripts/local_up.py --no-dashboard
```

- The supervisor started the broker (`rc2d-kafka`), the consumer and the read-only API on 8151; the
  replay origin served the verified recorded run on 8001.
- Real Wikimedia `recentchange` records flowed: 679 after the first seconds, 27,154 after 18 minutes,
  60,011 at 07:35, **99,875** at the end of the day, `quarantine_count` 0, `GET /metrics/windows`
  populated minute buckets (`2026-12-30T05:37:00Z` …).
- The built frontend (`frontend/dist`, commit `b667116`) was served with gzip on
  `http://127.0.0.1:8460` with `/api` proxied to 8151 — the preview handed to the founder.
- `GET /health`: `projection: readable`, `broker: reachable`, `source: recent_ack`,
  `consumer: progressing`.

## 2. A real public source, added and driven through the UI

Through the V1 Sources screen at `#sources` (kept unfolded for exactly this flow), on the live API:

| Step | What the UI showed |
|---|---|
| Add source → USGS polling → Add source | `1 configured`, `USGS polling · earthquake.usgs.gov`, state **Inactive**, id `7282aab322294f93a29394f299c35368` |
| **Validate** | `Valid · feed reachable; 7 features parsed` (a real request to `earthquake.usgs.gov`) |
| **Preview** | 5 real records with event times and digests (e.g. `2026-12-30T05:49:03.050Z`, `…05:44:24.730Z`, `…05:37:19.772Z`) |
| **Start** | `Connecting` → `Running · Streaming confirmed by the API`, `Records ingested 7`, `Last event 2026-12-30T05:56:40.004Z`, header `LIVE · derived from sources` |
| **Pause** | `Paused · Paused by the API; no records are being accepted.` (15 records at that point) |
| **Resume** | `Connecting` → polling again |
| **Disconnect** | `Inactive · Configured; the adapter process is not running.` |

`GET /sources` confirms the source persisted (`records_ingested: 15`, `last_event_at:
2026-12-30T05:58:26.749Z`, `state: inactive`) across the restarts below.

## 3. Persistence across restarts

- Restart at 07:00 UTC: the API came back with **54,405** events already stored (the count at the
  stop) and the USGS source still configured.
- Restart after the soak: the projection held **99,757** events.

## 4. Sustained-ingestion soak

Run 4 (`~/.capy/work/livelens-rc2d/soak_samples_run4.csv`, sampled every two minutes):

| Metric | Value |
|---|---|
| Window | 07:35:17 UTC → 09:05:44 UTC — **90 minutes** continuous |
| Events | 60,011 → 99,043 (**+39,032**), `quarantine_count` 0 |
| API process RSS | 37–39 MB, flat across the run |
| Kafka container memory | 407 MB → 475 MB over the run |
| Supervisor log | no `FAILED` line; the process was never restarted during the window |
| Device | the Capy link dropped 07:57–08:56 UTC (soak sampler gap); the stack kept running and the event count kept rising |

Earlier runs were interrupted by an upstream SSE disconnect, which is finding F1 below.

## 5. Reliability drills

| Drill | Observation |
|---|---|
| Upstream SSE stream cut mid-chunk | Reproduced three times (31 min, 10 min, 30 min of Wikimedia): `http.client.IncompleteRead` in `pipeline.frames` exited the adapter, `local_up.py` stopped the stack, **nothing was lost** (44,780 records stayed) and the failure was loud (`FAILED: source exited with code 1`). **Fixed** in `b667116`: `HTTPException` is now treated like any dropped connection and the source reconnects from the last acknowledged cursor. Regression test `test_source_reconnects_when_the_chunked_stream_is_cut`; Python suite 313 tests OK (5 broker-guarded skipped). |
| Broker unavailable | `docker stop rc2d-kafka`: `/health` reported `broker: unavailable`, `overall_status: degraded`, projection still readable — no number turned into a zero. |
| Broker restart at projection capacity | After the broker came back the consumer exited with `RuntimeError: Silver capacity reached; offset not committed` — the store was at its 100,000-record cap (documented: "no automatic expiry; consumption stops at capacity"), and the supervisor stopped the API with it. Finding F2. |
| API offline (UI) | `phase2d-harness.mjs`: the workspace shows the local-setup screen with the failed probe's own message (`GET /api/ingest/state — Projection request failed (404)`) and no readings. |
| Browser refresh | On `#ws` with live ingestion: readings present before the reload, the same four readings after it (`records 30,176 events · stored 56,406 events · throughput 2011.7 events per minute · freshness 56.2 minutes since the last ingest`). Under the backlog drain the first read took ~9 s; it settled after that. |
| WebGL context loss | `phase2a-harness.mjs` (81 checks) and `phase2b` both renderers: scenario, step, stage and Pebble state survive a real `WEBGL_lose_context`. |
| Malformed records | `tests/test_pipeline.py` (30 tests) covers frame rejection, quarantine counting and the payload-size cap; Python suite 313 OK. |
| Backpressure | `#lab` scenario plus `phase2b-harness.mjs`. |

## 6. Performance on the release-candidate build (mobile, gzip host, live ingestion)

Lighthouse mobile, SwiftShader, 4× CPU/network simulation, runs saved under
`renders/v2-phase2d/lighthouse/rc-*.json` and `ws-sustained-ingestion.json`:

| Route | Perf | A11y | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/` | 100 | 100 | 100 | 100 | 752 ms | 1352 ms | 19 ms | 0 |
| `#lab` | 98 | 100 | 100 | 100 | 1352 ms | 2350 ms | 90 ms | 0 |
| `#onboarding` | 98 | 100 | 100 | 100 | 1442 ms | 2132 ms | 56 ms | 0 |
| `#ws` (live ingestion) | 95 | 98 | 100 | 100 | 1572 ms | 2805 ms | 102 ms | 0.0085 |

The `#ws` CLS fix from earlier in the round holds (0.076 → 0.0085 against the 0.02 budget).

## 7. V1 colour-contrast findings are pre-existing

The same `a11y-check.mjs` (branch version, routes `pipeline`, `quality`, `consumers`, `replay`)
run against a build of the `v2` base (`origin/v2`, before any V2 phase) reported **14**
axe `color-contrast` cases on those V1 screens (`quality .failed`, `quality .eyebrow`,
`consumers .panel-head .small.muted`, `consumers panel-head h2`); the branch build reports **11**.
Both counts are recorded by the harness, not asserted; the V1 screens' markup and CSS are unchanged
by the V2 branch. They are V1 styling and stay as they are.

## 8. Findings left open

- **F2 — a full projection blocks the run.** At the 100,000-record Silver cap the consumer exits
  (`Silver capacity reached; offset not committed`) and `scripts/local_up.py` stops the API with it,
  so the workspace is unreachable until the store is cleared (`--down --remove-volumes`, or a new
  `LIVELENS_LOCAL_ROOT`). Documented V1 retention behaviour; the loud stop is the supervisor's rule
  for any dead child. Not changed here.
- V1 screens still carry the colour-contrast cases above.
- The soak's remaining limits: the Capy device link dropped twice during the day (07:57–08:56 and
  earlier at 06:31), which shows in the sampler as a gap, not as an ingestion stop.

## 9. Other evidence in this round

- `renders/v2-phase2d/interaction.mp4` — 63 s continuous tour (landing → lab scenario/failure/
  recovery → onboarding → workspace → mobile) driven by `frontend/scripts/phase2d-record.mjs`
  against the live runtime; marks in `interaction-marks.json`.
- `renders/v2-phase2d/artboard-comparison.html` / `.png` — integrated build against the artboards.
- `renders/v2-phase2d/results.json` — `phase2d-harness.mjs` **83/83** after `#sources` was unfolded
  (the fold check for `#sources` was removed with the fold).
- `npm test` 224/224, `tsc` clean, `npm run build` clean, V1 release gate 5/5 (see
  `evidence/v2_phase2d_2026-12-29.md`), Python suite 313 OK (5 skipped).
