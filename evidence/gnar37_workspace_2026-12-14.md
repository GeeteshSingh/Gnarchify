# Phase 4 workspace home and read-only evidence (GNAR-37, 2026-12-14)

Host `opstree-Latitude-3410`, Linux x86_64. Node v22.23.1, Python 3.12.3 (venv
`~/.capy/work/venvs/livelens`), FastAPI 0.165.2/Uvicorn 0.34.2, axe-core 4.11.1, headless
Google Chrome. API on `127.0.0.1:8137`, Vite dev proxy on `127.0.0.1:5237`. No broker, no paid
service; `LIVELENS_KAFKA_BOOTSTRAP` unset and `LIVELENS_V3_EVIDENCE` written only by the harness.

## What was run

```
frontend$ npm test          # 97 tests, 0 fail (14 new workspace tests)
frontend$ npm run build     # tsc --noEmit clean, vite build ok
frontend$ bash scripts/run-workspace-harness.sh
```

`run-workspace-harness.sh` starts the real `livelens.api:app` against two seeded SQLite stores,
the Vite proxy and headless Chrome, then drives `scripts/workspace-harness.mjs`.

## Result — all assertions passed

The harness picks the home variant from real control-plane state and asserts each screen against
its endpoint:

| Case | Assertion | Observed |
|---|---|---|
| home-idle | empty stores → `data-variant=idle`, "No source is configured", onboarding steps | variant `idle` |
| home-active | one running source (128 records) → `active`, "1 of 1", 128 shown | variant `active`, records 128 |
| source-detail | row Inspect → detail; records/last event equal `GET /sources` | 128 / `2026-12-14T08:03:00.000Z`, lifecycle Running |
| quarantine | `dlq-total` equals `GET /v3/dead-letters.total`; reason codes shown | 2, `schema_mismatch`, `csv_injection_guard` |
| quality | counts equal `GET /v3/data-quality`; a non-zero quarantine reads Fail | events 3, quarantined 2 |
| consumer-not-measured | absent evidence → "Not measured", no guessed number | `available=false` on both endpoints |
| consumer-measured | evidence written → group and partition count equal endpoint | group `livelens-silver`, 1 partition |
| home-failure | failed source listed first, real `last_error` shown | USGS source, "upstream returned HTTP 503 after 3 attempts" |
| a11y-* | axe 0 violations and painted contrast 0 failures, light+dark, 1440+390 for every screen/variant | 0 / 0 in all cases |

Screenshots: `evidence/gnar37/{home-idle,home-active,home-failure,source-detail,quarantine,quality,consumers}-{light,dark}-1440.png`
and the light 390 captures. Transcript: `evidence/gnar37/workspace-harness-transcript.json`;
raw run: `evidence/gnar37/harness.log`.

## Sources of truth

- Home: `GET /sources` + `GET /ingest/state`, plus `GET /health`, `/metrics/windows`, `/provenance` for processed counts.
- Quarantine: `GET /v3/dead-letters`.
- Data quality: `GET /v3/data-quality`.
- Consumer and recovery: `GET /v3/consumer-lag`, `GET /v3/recovery`.

## What the backend still does not expose

- `/v3/dead-letters` returns topic/partition/offset/source/reason/digest only; there is no per-record event time or payload preview, and no filter by source or reason.
- `/v3/data-quality` returns counters and reason counts, not a timestamped quality series unless `LIVELENS_V3_EVIDENCE` supplies `quality_series`; `series` is empty on the default path.
- `/v3/consumer-lag` and `/v3/recovery` read an evidence file; with no file they return `available:false`, and there is no live broker query. Consumer lag is therefore "not measured" on the default path by design.
- No endpoint exposes per-source last-committed offsets live; only recorded lag evidence carries them.

These render as "not measured", never as zero.
