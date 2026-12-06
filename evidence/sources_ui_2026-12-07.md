# Data Sources workspace evidence — 2026-12-07

Host: opstree-Latitude-3410, Linux x86_64, Node 22.23.1, Python 3.12.3, Chrome 154.0.8037.57.
Isolated stack: reference contract server `127.0.0.1:8031` (Python stdlib, in-memory),
Vite `127.0.0.1:5197` proxying `/api` to it, Chrome headless with `--remote-debugging-port=9227`.
The GNAR-25 backend is now on `main` (merged as 7dfc9b3). After reconciling with its contract the same
harness was re-run against the real FastAPI control plane on loopback with a real Kafka broker and
the real Wikimedia stream (`evidence/sources_ui_harness_real_backend_2026-12-07.log`); the earlier
reference-server run is kept as history. The real backend has no authentication surface, so the
permission-refusal branch is covered by unit tests and the reference-server run, while the real run
exercises a 404 refusal instead.

## Commands actually run

```
cd frontend
npm ci --no-audit --no-fund
npm test                                  # 52 tests, 0 fail (13 new source tests)
npm run build                             # tsc --noEmit + vite build, exit 0
npx vite --host 127.0.0.1                 # LIVELENS_FRONTEND_PORT=5197 LIVELENS_API_PORT=8031
python3 scripts/sources_contract_server.py # SOURCES_API_PORT=8031
node scripts/sources-harness.mjs           # 12 steps, exit 0
node scripts/sources-a11y.mjs              # 12 cases, 0 axe violations, 0 contrast failures
node scripts/sources-shots.mjs             # 16 screenshots
```

## Results

| File | What it shows |
|---|---|
| `evidence/sources_ui_tests_2026-12-07.log` | 52 node tests pass; the new suite covers every control's request, state words/tones, action enablement, removal default, error mapping and upload validation |
| `evidence/sources_ui_build_2026-12-07.log` | TypeScript and production bundle build |
| `evidence/sources_ui_harness_2026-12-07.log` | Empty state, add, validate, preview (5 rows), double-click start → 1 request and running server state, pause, resume, disconnect, failed validate with HTTP 503 detail, permission refusal stays idle, non-CSV rejection, CSV upload, removal confirmation with data kept (`purge_data=false`) |
| `evidence/sources_ui_a11y_2026-12-07.json` | 12 cases (2 themes × 2 viewports × workspace/add form/removal dialog), axe 0 violations, painted contrast 0 failures, lowest measured pair 5.10:1 |
| `evidence/sources-ui/{light,dark}-{1440x900,390x844}-{running,failed,empty,removal}.png` | The workspace with a live running source, a failed source with its reason, the empty state and the removal confirmation, both themes and both sizes |

Status: real, isolated local stack. The reference server is not the production backend; it is a
contract fixture and is named as such here so no result claims the GNAR-25 implementation.

