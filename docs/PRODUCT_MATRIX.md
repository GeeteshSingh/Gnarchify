# Product matrix — LiveLens, Phase 0 (2026-12-14)

Truth check against `main` at `39dcb5cc`, the running stack (frontend :5174, API :8010) and a source read of
every route. This is a feasibility map, not a specification; `docs/MASTER_SPEC.md` remains the spec.
Evidence: `evidence/product_audit_2026-12-14/` (screenshots are existence/size only — pixels were not inspected).

| Feature | Existing capability | Required change | Dependencies | Risk | Verdict |
|---|---|---|---|---|---|
| Landing page | None. App boots straight into `#overview` (`frontend/src/main.tsx`); no marketing or entry screen. | Build a static landing/entry page introducing the product and routing to `#overview`. | None blocking. | Low. Pure static; no data contract. | BUILD |
| Navigation / information architecture | 5-route rail (Overview, Pipeline Health, Data Explorer, Source Inspector, Alerts) + `#replay` in `main.tsx`; hash routing, skip link, theme toggle. | Keep rail; decide whether landing sits outside the rail and whether Replay gains a nav entry (currently only a topbar link). | Landing page. | Low. Routing is centralised and small. | EXTEND |
| Source add / validate / preview / start / pause / resume / disconnect / remove | Full lifecycle in `frontend/src/routes/Sources.tsx` + `api.py` (`POST /sources`, `PATCH`, `/validate`, `/preview`, `/start`, `/pause`, `/resume`, `/disconnect`, `DELETE`). Actions gated by state in `sourceActions` (`sources.ts`). | Reuse as-is; only surface any missing states (e.g. `failed` start affordance already present). | Running ingest worker. | Low. Well-tested (312 backend tests). | REUSE |
| CSV upload | `AddSource` dropzone + `POST /uploads/csv` (`csv_ingest.py`), size cap `MAX_UPLOAD_BYTES`, progress UI, CSV-injection-safe export. | Reuse. | None. | Low. | REUSE |
| Pipeline topology and health states | `routes/Pipeline.tsx` lays out components from `/health/snapshot`; 4 states green/amber/red/grey with evidence in `health.py`; data vs control edge layering; live 11 components observed. | Reuse topology; optionally add a per-node drill-down link (some nodes already open Source Inspector). | `/v3/lineage` for richer edges. | Med. Graph layout is custom; dense graphs could overflow. | EXTEND |
| Data explorer tiers | `routes/Explore.tsx` + `/explore/tiers`, `/explore/{tier}`, `/{tier}/schema`, `/{tier}/export.csv`, `/{tier}/record/{key}`; bronze 25202 / silver / gold; filters, cursor paging, detail, capped export. | Reuse; add tier/timestamp cross-linking from other routes if desired. | Projection DB. | Low. Contract-tested (`docs/DATA_EXPLORER_CONTRACT.md`). | REUSE |
| Analytics / anomaly panel | `Overview.tsx` analytics bars + `/metrics/analytics`, `/metrics/anomalies`, `/metrics/windows`; Alerts `AnomalyChart`. | Reuse; keep the "uncalibrated, not a probability" framing. | Anomaly estimator. | Low. | REUSE |
| Alerts | `routes/Alerts.tsx` shows flagged/scored/unscored windows from `/metrics/anomalies`; explicitly no persistence, ack, or history endpoint. | Extend only if persisted alert records/acknowledgement are in scope (currently absent by design). | New persistence + endpoints if extended. | Med. Scope creep; touches data model. | DEFER |
| Recorded replay | `ReplayApp` in `main.tsx` + `#replay`, `loadReplay`, integrity-verified artifacts via replay origin (:8001). | Reuse. | `docs/LOCAL_RUN_CONTRACT.md`, artifact export. | Low. | REUSE |
| Override panel | `frontend/src/OverridePanel.tsx` + `POST/GET /classification/override`, append-only hash-chained audit trail, 503-safe read-only fallback. | Reuse. | `overrides.py`. | Low. Contract-tested. | REUSE |
| Classification | `routes/Inspector.tsx` + `/classification`, labelled heuristic with UNKNOWN and reason codes; explicitly not a health signal. | Reuse. | None. | Low. | REUSE |
| MCP tools | 8 read-only tools in `src/livelens/mcp/tools.py` (+ `server.py`), backed by V1/V3 reads; **not reachable from the UI**. | No UI change needed unless exposing a status surface; document/keep server-side. | MCP server transport. | Med. Path is untested from the web; separate process. | DEFER |
| Spark runtime | Optional profile: `requirements-spark.txt`, `scripts/spark_stream.py`, `spark_verify.py`, `spark_bench.py`; ADR-005; not imported by the default path. | None for V1; V2 slab already measured. Not user-facing. | Java 21, PySpark extra. | Med. Heavy, off default path. | DEFER |
| Playground scenario engine | **None.** No scenario/playground code or route exists. | Build a scenario runner (synthetic feed or replay-driven) behind a new route/API. | Synthetic demo (`synthetic_demo.py`) as seed. | High. New subsystem, new contracts. | BUILD |
| Playback controls | Replay renders static recorded windows; **no play/pause/scrub**. CREW scope defers timeline scrubbing. | Add playback only if scoped; otherwise static replay stays. | Replay artifacts. | Med. Deferred by rule. | DEFER |
| Architecture feasibility checker | **None.** No checker tool or endpoint exists. | Build a checker (validate a described topology against known adapters/contracts). | Health contract, adapter list. | High. Net-new engine + UX. | BUILD |
| Design tokens and component library | `design-system/tokens.css` (362 lines), `tokens.json`, `style-tile.html`; shared `components.tsx` (Panel, State, StatusTag, charts). | Reuse; extend components for any new surfaces (landing/playground/checker). | None. | Low. vetted by ui-ux-pro-max. | REUSE |
| Static hosting | Vite build (`frontend/vite.config.ts`, proxies `/api` and replay), app is a static SPA served by dev server; no committed production hosting config. | Add a documented static build/serve path (build output + preview) if a hosted demo is required. | Build toolchain. | Low. No backend coupling beyond proxies. | EXTEND |

## What is functional

All five rail routes and `#replay` load against the live stack: Overview (activity + analytics + anomalies),
Pipeline (11-component topology with 4-state health), Data Explorer (bronze/silver/gold with filters, detail,
CSV export), Source Inspector (classification, windows, override trail, USGS poll accounting), Alerts
(anomaly score vs threshold). Source lifecycle, CSV upload, overrides, replay and the read-only API are working
and covered by 29 backend test modules.

## What is unreachable from the UI

- The eight MCP tools (`src/livelens/mcp/tools.py`) — server-only, no screen.
- The V3 evidence endpoints (`src/livelens/api_v3.py`: consumer-lag, dead-letters, data-quality, lineage,
  recovery) — consumed by MCP, surfaced only partially (lineage sips into Pipeline), not as first-class screens.
- `GET /provenance`, `/sources/usgs`, `/sources/csv`, `/publish/*` — thin/backing endpoints with no dedicated view.
- Spark runtime — a scripted profile, never in the product UI.

## What is broken or fragile

- `STATUS.md` is self-superseded and stale; several capability claims live only in prose, not in a screen.
- Pipeline graph layout (`layout()` in `Pipeline.tsx`) is hand-rolled longest-path layering; dense or cyclic
  topologies risk overlap. Overall health read `degraded` during the audit (grey/amber mix) — expected, but
  grey dominates (7 of 11 components), so the topology leans on "unknown" more than "healthy".
- No frontend unit tests committed (`0` `*.test.ts*`); UI verification depends on off-repo harnesses.
- `tests/test_ingest_control.py::test_stalled_publish_is_named_in_health_and_recovery_clears_it`
  hardcodes a batch `stage_at` of `2026-12-07T05:00:00Z`; health applies a 24 h freshness window to
  "now", so from 2026-12-08 onward the probe reports `grey` (stale) instead of `amber`, and the test
  fails on any run after that date. Time-bomb test; unrelated to the docs-only PR that surfaced it.
- No persisted alerts (flag absence is explicitly "not an all-clear"), which can read as a gap to users.
- No production static hosting config; the SPA only runs via the Vite dev server today.

## Next three highest-value unblocked tasks

1. Add the landing/entry page and give Replay a rail entry — smallest complete step that turns an app into a
   presentable product (BUILD + EXTEND, no backend risk).
2. Surface the V3 evidence already built (dead-letters, data-quality, consumer-lag) as read-only screens behind
   the existing routes — high value, endpoints exist, no new contracts.
3. Commit a minimal frontend test harness (or vitest smoke for the six routes) so route regressions stop relying
   on external harnesses — closes the `0`-frontend-tests fragility before new BUILD work lands.
