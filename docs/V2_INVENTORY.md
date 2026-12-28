# V2 Inventory and Preservation Contract

Status: Phase 1 contract, written 2026-12-28 against `main` `6eae4d4` (production tag `v1.0.0` at `976603b`).
Authority: this file records what V2 **may** restyle and what **must not** change. Where it conflicts with
`docs/MASTER_SPEC.md`, the master spec wins; log the conflict in `docs/CONTRADICTIONS.md` instead of choosing silently.

Vocabulary used below:
- **Skin** — HTML structure, class names, CSS, tokens, layout, iconography, motion, copy tone. V2 may replace it freely.
- **Engine** — a pure, unit-tested module (scenario playback, rule evaluation, chart maths, formatters). The UI consumes it. V2 may not change its semantics without a new test + evidence file.
- **Contract** — a wire format, hashed identity, header, env/startup contract, or security property. V2 may not change it at all.

---

## 1. Routes

Hash router in `frontend/src/routes.ts` (`screenFromHash`). Every route except `landing`, `playground` and `replay` belongs to the Engineering Workspace and requires the local runtime.

| Route hash | Screen / component | Runtime | Engine or data source | V2 may change (skin) | V2 may not change |
|---|---|---|---|---|---|
| `` (empty) | `routes/Landing.tsx` | static, no `/api` | `heroDemo.ts` reducer, `PIPELINE_STAGES` | Full recomposition, 2.5D pipeline visual, typography, copy layout | The five stage ids/names (`collect/store/clean/analyse/deliver`); the live hero demonstration must remain driven by the same reducer; every example value stays labelled example; `data-route="landing"`, `data-testid="workspace-requirement"`, `data-testid="recorded-run-note"` hooks stay until their harnesses are updated in the same PR. |
| `#playground` | `routes/Playground.tsx` | static, no `/api` | `playground/scenarios.ts` (4 scenarios), `playback.ts`, `fixtures.ts` | Layout, stage cards, timeline, controls, motion, copy layout | Scenario ids (`normal`, `source-failure`, `quarantine`, `backlog`), deterministic step records and counts, reconciliation `received = accepted + quarantined + pending`, `RECORDED`/`SYNTHETIC` labels, provenance strings. |
| `#playground/architecture` | `routes/ArchitectureChecker.tsx` | static, no `/api` | `playground/checker.ts` + `architecture-rules.v1.json` | Input layout, node visualisation, findings presentation | Rule set version `v1`, rule ids `ARCH-001`…`ARCH-010`, thresholds in the JSON, `Design` field names and option values, `parseNumberInput` validation (never clamp), every outcome states rule id + ruleset version + used values (`formatRuleOutcome`), no invented estimate. |
| `#replay` | `routes/Pipeline.tsx` (Recorded Run) | static; reads three same-origin JSON artifacts only | `replay.ts` | Visual treatment, provenance presentation | Zero `/api/*` requests (GNAR-49), the three artifact names (`demo.json`, `manifest.json`, `pipeline_run.json`), SHA-256 chain rendering, `RECORDED`/`NOT LIVE` banner, freshness against the recording clock, timeout vs integrity wording (GNAR-66). |
| `#home` | `routes/Home.tsx` | workspace — local runtime | `GET /sources`, `GET /ingest/state`, projection | Layout and visual system | Three variants chosen from real state only; no invented numbers; local-setup screen (`RuntimeRequired`) on static host; no "failing dashboard". |
| `#overview` | `routes/Overview.tsx` | workspace | `GET /metrics/windows`, `/metrics/analytics`, `/metrics/anomalies`, `/health/snapshot` | Charts styling within the token palette; layout | Anomaly score is uncalibrated ("score 0.NN · uncalibrated", never a %); 60-window warm-up shown; frozen estimator `1c6a8834334bf7e0`; missing value renders `—`. |
| `#pipeline` | `routes/Pipeline.tsx` (Data Journey) | workspace | `GET /health/snapshot` | Graph presentation | Probe-derived states only, data vs control topology, missing component says "not measured". |
| `#explore` | `routes/Explore.tsx` | workspace | `/explore/{tier}` keyset API, export CSV | Table/chart skin | Server-side filters and keyset paging, bounded tiers, CSV-injection-safe export, allow-listed display fields, nulls as `not provided`. |
| `#sources` | `routes/Sources.tsx` | workspace | `/sources/*` lifecycle API | Form design, assistant-guided onboarding | Offers only `wikimedia.recentchange`, `usgs.earthquakes`, `csv.batch` (no generic URL kind); one request per double click (single-flight); no purge on disconnect by default; real validation detail surfaced. |
| `#source?id=` | `routes/SourceDetail.tsx` | workspace | `/classification`, `/classification/override` | Skin | `POST` body `{source, actor, reason, from_label, to_label}`; append-only hash-chained history; override offered only when GET advertises a writable store; 503 rolls back optimistic row. |
| `#quarantine` | `routes/Quarantine.tsx` | workspace | `/v3/dead-letters` | Skin | Read-only; reason codes and digests only; "not measured" where absent. |
| `#quality` | `routes/Quality.tsx` | workspace | `/v3/data-quality` | Skin | Counts come from the API; no synthetic expectations. |
| `#consumers` | `routes/Consumer.tsx` | workspace | `/v3/consumer-lag`, `/v3/recovery` | Skin | `available: false` renders "not measured"; never zero for unknown. |
| `#alerts` | `routes/Alerts.tsx` | workspace | `/metrics/anomalies` | Skin | Same anomaly honesty as Overview. |

## 2. UI engines

| Engine | File | Tests / harnesses | V2 contract |
|---|---|---|---|
| Scenario engine | `frontend/src/playground/scenarios.ts`, `playback.ts`, `fixtures.ts` | `playground.test.mjs`, `playground-harness.mjs` | Deterministic, seeded (mulberry32), same scenario + step → identical records/counts/states. No `Math.random`. V2 reads it; never forks it. |
| Architecture rule engine | `frontend/src/playground/checker.ts`, `architecture-rules.v1.json` | `architecture.test.mjs`, `architecture-harness.mjs` | Pure functions `derive`, `evaluateCondition`, `evaluate`, `formatRuleOutcome`, `parseNumberInput`, `humanize`. Rules remain data in JSON with version/updated/thresholds. Schema is frozen for V2; a new field is an additive JSON entry plus tests. |
| Replay verification | `frontend/src/replay.ts` | `replay-failure.test.mjs`, `replay-regression-check.mjs`, `usgs-check.mjs` | Hash verification, three-state failure classification (unavailable / unpublished / integrity), 10 s watchdog → `timeout`. |
| Chart maths | `frontend/src/chart.ts`, `components.tsx` (`ColumnChart`, `AnomalyChart`, `ChartTable`) | `chart.test.mjs`, `chart-bounds-check.mjs` | Horizontal gridlines only, labelled threshold, four non-data states, data-table alternative. V2 may restyle marks; may not remove the data table or change axis semantics. |
| Motion layer | `frontend/src/motion.ts`, `motion-ui.tsx`, `style.css` | `motion.test.mjs`, `motion-loading-harness.mjs` | 180 ms content entrance, 120 ms press, 240 ms movement, no layout-shifting animation, `prefers-reduced-motion` collapses to instant, loading deferral 150 ms, single-flight guard. |
| Tokens | `design-system/tokens.json` → `tokens.css` | `scripts/build_tokens.py --check`, `scripts/design_check.py` | V1 tokens remain valid; V2 adds the `v2` namespace. No raw hex or magic size in components. |

## 3. API and workspace contracts (must not change in V2)

All workspace calls go through `/api/*`; static build must remain backend-free on public routes.

| Contract | Endpoints | Source | Invariants |
|---|---|---|---|
| Ingestion control | `GET/POST /sources`, `POST /sources/{id}/validate|preview|start|pause|resume|disconnect|publish/{retry,abandon}`, `POST /uploads/csv`, `GET /ingest/state` | `src/livelens/api.py`, `ingest_control.py`, `docs/INGESTION_CONTROL_CONTRACT.md` | Only three source kinds; validation before start; CSV caps 1 MiB / 1,000 rows / 64 cols / 4,096-char fields; digest-named `0600` spool with `O_EXCL`; publish only on operator confirmation; removal keeps data unless explicitly purged; bounded queues; dropped events counted. |
| Explore | `GET /explore/tiers`, `/explore/{tier}`, `/explore/{tier}/schema`, `/explore/{tier}/record/{key}`, `/explore/{tier}/export.csv` | `explore.py`, `docs/DATA_EXPLORER_CONTRACT.md` | Keyset pagination, bounded page size, allow-listed fields, CSV formula-injection neutralisation, no raw payload leak. |
| Health and projection | `GET /health`, `/health/snapshot`, `/metrics/windows`, `/metrics/analytics`, `/metrics/anomalies`, `/provenance`, `/limits` | `api.py`, `health.py`, `docs/HEALTH_CONTRACT.md`, `docs/HEALTH_CONTRACT.md` schema `livelens.health/1` | Typed snapshot; probe-derived states; replay emitted as recorded; `RequestBudget` 120/2 per second/8 in flight; missing fields stay null. |
| Override | `GET/POST /classification/override` | `overrides.py`, `docs/OVERRIDE_CONTRACT.md` | Hash-chained append-only history; actor + reason required; clear recorded as an event; no connection/offset mutation. |
| v3 evidence | `GET /v3/consumer-lag`, `/v3/dead-letters`, `/v3/data-quality`, `/v3/lineage`, `/v3/recovery` | `api_v3.py` | Evidence-file backed by default; absent → `available: false`, never 0. |
| Security headers and static deploy | `docs/STATIC_DEPLOY.md`, `frontend/public/_headers` (if present), hash routing | Build | Hash routing so a subpath needs no rewrite; `VITE_BASE` contract; no third-party request from the public bundle; no telemetry; no API key. |
| Identity / hashing | `scripts/export_demo_replay.py`, `scripts/verify_pipeline_replay.py`, `src/livelens/evolution.py` | Detector config hash `b8fb072880a5cc1c`, estimator hash `1c6a8834334bf7e0`, replay digest `d10db6c6…` | Deterministic identity and hash verification unchanged. |
| Workspace isolation | `src/livelens/local_run.py`, `docs/LOCAL_RUN_CONTRACT.md` | Control plane binds loopback only; public host serves static bundle + three replay artifacts; local-setup honesty (`RuntimeRequired`) never shows fabricated or zero measurements. |
| Delivery semantics | `docs/DELIVERY_SEMANTICS.md`, `src/livelens/silver.py` | Deterministic `event_id` dedup, quarantine metadata only, **three synchronous SQLite commits per event** are documented in `docs/PERFORMANCE_LIMITS.md`; a V2 performance change is a backend ADR, not a UI phase. |

## 4. Release-gate harnesses that currently guard the contracts

`frontend/scripts/gate-release.sh` builds once, seeds a projection, starts the API + replay artifact server + `vite preview` + headless Chrome, then runs:

| Step | Harness | Guards |
|---|---|---|
| capture identity | `landing-harness.mjs` | route identity, one `h1`, hero controls, CTA navigation, overflow, axe, light/dark distinction |
| playground scenarios and playback | `playground-harness.mjs` | scenario determinism, step geometry during transitions, counters, motion states |
| checker rules | `architecture-harness.mjs` | rule outcomes, ruleset version, input validation, findings |
| responsive overflow and desktop panes | `responsive-harness.mjs` | 64-case overflow matrix (light/dark, 390–1440), checker panes |
| workspace hierarchy | `workspace-hierarchy-harness.mjs` | rail order, Advanced group, first viewport |
| accessibility and contrast | `a11y-check.mjs` | axe 0, painted contrast, both themes, 1440/390 |
| design-system parity, collision and coverage | `design-consistency-harness.mjs` | token-only styling, badge collision, coverage |
| motion and loading system | `motion-loading-harness.mjs` | 180/120/240 ms, reduced-motion collapse, CLS, replay states |

Unit and static checks outside the shell gate: `frontend` `npm test` (18 node test files), `npm run build` (`tsc --noEmit && vite build`), `python3 scripts/design_check.py`, `python3 scripts/build_tokens.py --check`, Python `unittest` (312 tests), `scripts/verify_secrets.py`, and CI jobs `verify` + `RELEASE_GATE` + `PIPELINE_REPLAY` + `SPARK_PROFILE`. A V2 PR must keep all of them green; if a harness asserts a V1-specific CSS detail that V2 intentionally replaces, the harness is updated in the same PR with the new assertion and an evidence file — never deleted or loosened to a no-op.

## 5. Evidence and global invariants

- No fabricated values: missing → `—` or an explicit state, never `0`.
- Six operational states remain the only state vocabulary: `healthy`, `degraded`, `stale`, `replaying`, `failed`, `unknown`, each with label + glyph + colour.
- Confidence is `score 0.NN · uncalibrated`, never a probability or percentage.
- Replay is always visible (`REPLAYING` chip + banner, recording clock).
- No external network request from the public bundle, no telemetry, no LLM key, no paid asset.
- Accessibility: axe 0, painted contrast pass in both appearances, 44 px touch targets below 768, keyboard reachable, focus visible, reduced-motion collapse.
- `v1.0.0` tag, the rollback deployments and the frozen detector config are untouched.
