# Product audit capture — 2026-12-14 (GNAR-33)

Phase 0 product audit against `main` at `39dcb5cc164623e8b835c4b9fbde7563c69df015`.

## Environment

- Host: `opstree-Latitude-3410`, Linux x86_64, 8 vCPU, 15.4 GiB RAM.
- Python 3.12.3, Node v22.23.1.
- Chromium: `~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome` (`Google Chrome for Testing 159.0.8154.6`).
- Running stack: frontend `http://localhost:5174` (HTTP 200), API `http://localhost:8010` (HTTP 200).

## Screenshots (headless, viewport 1440×900)

Captured with `chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars
--window-size=1440,900 --virtual-time-budget=6000 --screenshot=<file> http://localhost:5174/#<route>`.
The auditor cannot see the rendered pixels; these record route existence and size only. DOM
facts below are read from the API and route source, not from the images.

| File | Route | Bytes |
|---|---|---|
| `overview.png` | `#overview` | 99453 |
| `pipeline.png` | `#pipeline` | 125131 |
| `explore.png` | `#explore` | 111622 |
| `sources.png` | `#sources` | 106854 |
| `alerts.png` | `#alerts` | 91208 |
| `replay.png` | `#replay` | 103427 |

## API facts read during the audit (curl, raw output)

- `GET /health` → `{"status":"ok","scope":"projection only","overall_status":"degraded",...}`.
- `GET /health/snapshot` → 11 components:
  `source:wikimedia.recentchange=grey, source:usgs.earthquake.summary=amber, source:upload.csv=grey,
  kafka=green, bronze=amber, dlq=grey, silver=amber, gold=grey, schema_registry=grey, api=amber, dashboard=grey`.
- `GET /sources` → one configured `upload.csv` source, state `inactive`, 1308 records ingested.
- `GET /explore/tiers` → bronze 25202 rows (upload.csv 654, usgs 957, wikimedia 23591), plus silver/gold.
- `GET /v3/lineage` → 8 edges, 50 samples.
- `GET /v3/consumer-lag`, `/v3/dead-letters`, `/v3/data-quality`, `/v3/recovery` present (api_v3.py).

## Route/feature inventory at a glance (source reads)

- Routes: `frontend/src/routes/{Overview,Pipeline,Explore,Inspector,Sources,Alerts}.tsx`; routing and
  replay screen in `frontend/src/main.tsx` (`#overview #pipeline #explore #sources #alerts #replay`).
- API routes: `src/livelens/api.py` (28 endpoints) + `src/livelens/api_v3.py` (V3 evidence reads).
- MCP: 8 read-only tools in `src/livelens/mcp/tools.py` (server, not UI-reachable).
- Tests: 29 backend `tests/test_*.py`; 0 frontend `*.test.ts*` unit files (UI harness lives under `~/.capy/work`).
- Evidence corpus: 419 files under `evidence/`.
- No landing page, no playground/scenario engine, no architecture feasibility checker anywhere in source.
