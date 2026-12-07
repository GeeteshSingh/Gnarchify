# GNAR-31 reason honesty — every component says what is true and why (2026-12-07)

Branch `GNAR-31-followup`, based on `main` 8c705ae. Every `/health/snapshot` reason now states what
is true and why it maps to that colour, in operator words; an amber component is never described by
a success-sounding reason.

## Before / after on the founder instance

`/health/snapshot` was captured read-only from the founder preview API (`127.0.0.1:8010`, old code)
and from a **copy** of its state databases run with this branch (`127.0.0.1:8044`); the founder data
was not modified. Raw JSON: `evidence/gnar31r/health_before.json`, `health_after.json`,
`health_recovered.json`, `ingest_after.json`.

Selected components:

| component | before | after |
|---|---|---|
| overall | amber | amber (green after the legacy batch was abandoned) |
| source:wikimedia.recentchange | grey · "expected exactly one source state row" | grey · "no Wikimedia source is configured; its acknowledgement state is absent, not a fault" |
| source:upload.csv | amber · "batch metadata readable" | amber · "CSV publish bd1a817fe9ea failed (… marked failed); retry or abandon. 1 failed, 0 unfinished" |
| bronze | amber · "topic present" | amber · "topic … present with 3 partitions; amber because it depends on source:upload.csv, which is amber: …" |
| silver | amber · "projection readable" | amber · "projection database readable: 23613 events, 0 quarantined; amber because it depends on bronze, which is amber: …" |
| api | amber · "API answered this snapshot request" | amber · "API answered…; amber because it depends on silver, which is amber: …" |
| dlq | grey · "topic not present in broker metadata" | grey · "DLQ topic … is not provisioned and no rejected frames are recorded; absent, not a fault" |
| schema_registry | grey · "not configured (LIVELENS_APICURIO_URL)" | grey · "… unset; envelopes are validated locally, so this is not monitored, not a fault" |
| dashboard | grey · "no dashboard telemetry is recorded" | grey · "dashboard liveness is not monitored (no telemetry is recorded); unknown does not mean the dashboard is down" |
| gold | grey · "…observation is stale" | grey · "aggregate windows readable: 24 windows from 1 sources; latest window …; the last observation is 9 h old, past the 5 min freshness window, so this is stale, not a failure" |

After `POST /publish/{digest}/abandon` on the legacy batch (no owning source), the overall status is
**green** and `source:upload.csv` reads "0 CSV publish batch(es) complete; no unresolved batch".

## Legacy batches

`GET /ingest/state` now carries a top-level `batches` array: `digest`, `source_id` (null when no
source owns it), `stage`, `started_at`, `age_seconds`, `acknowledged`, `total`, `stalled`, `reason`.
A legacy `publishing` row with no `stage_at` is treated as stalled, marked failed with a reason, and
can be abandoned with `POST /publish/{digest}/abandon` (digest-addressed) in addition to the
per-source route. Read helpers tolerate pre-migration CSVs (missing `stage_at`/`last_reason`).

## Tests

- `tests/test_health_snapshot.py`: dependency amber reason contains "amber because it depends on" and
  the upstream cause; unmonitored probes (registry, dashboard, API) state "not a fault"/"unknown does
  not mean".
- `tests/test_ingest_control.py::test_legacy_batch_without_owner_is_listed_and_abandonable_by_digest`:
  a legacy batch with no source is listed in `/ingest/state.batches` with `source_id: null` and the
  abandon route clears it; the stalled-publish recovery test still passes.
- Backend `Ran 312 tests ... OK (skipped=5)`; frontend `tsc` clean, `npm test` 83 passed.

## Limits

The before snapshot is the founder instance's real output; the after snapshot runs this branch
against a copy of its databases (the founder process was not restarted or migrated). Reasons chain
transitively, so a deep dependency can make an amber reason long; it remains truthful.
