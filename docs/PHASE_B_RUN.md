# Phase B experimental slice

## One-command synthetic preview

From the repository root, run:

```sh
bash scripts/run_synthetic_demo.sh
```

On first run this creates `~/.capy/work/venvs/livelens-synthetic-preview` and downloads the pinned
Python dependencies; Python 3.12, venv support and package-network access are required. It then
serves an API at `127.0.0.1:8000` (override with `LIVELENS_DEMO_PORT`). The preview is a fixed,
hand-authored synthetic fixture with a `SYNTHETIC PREVIEW — NOT LIVE` label on every successful
preview route response. It has no broker, source connection or dashboard. `/provenance` explicitly reports
`demo_replay: not_established`. This command is **not** a full V1 launch and is not DEMO_REPLAY.
Stop it with Ctrl-C.

This preview is separate from the public-USGS `DEMO_REPLAY` artifact described below. A full
replay dashboard is not implemented.

## Recorded public-USGS DEMO_REPLAY

The checked-in aggregate-only artifact under `evidence/demo_replay_usgs_verified_2026-12-06/`
comes from one actual USGS HTTPS snapshot, recorded to a dedicated local Kafka Bronze capture topic,
copied to a separate Bronze replay topic, then replayed through two fresh consumer groups and
independent Silver/Gold projections. Both topics are configured for 24-hour retention eligibility;
topic metadata is not deleted automatically. The ten observed records produced
matching projections; no raw events, event identifiers, locations, titles or editor data are
exported. `recorded_at` is the adapter machine's post-read receipt time, not the viewer's clock;
clock synchronization was not independently verified.

Verify the static files and one local HTTP serve:

```sh
PYTHONPATH=src python3 scripts/verify_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06 --serve-check
```

To serve the same verified, fixed bytes on loopback, without a broker or analytics backend:

```sh
PYTHONPATH=src python3 scripts/serve_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06 --port 8000
```

Stop with Ctrl-C. The server verifies bounded, allowlisted canonical artifacts before loading
them, serves only `/demo.json`, `/manifest.json` and `/pipeline_run.json`, and has a process-local
120-request burst / two-per-second budget. It is a single-threaded local preview, not a production
server. Do not run it on the same port as the synthetic preview.

`demo.json` carries `mode: DEMO_REPLAY`, a historical **NOT LIVE** banner, receipt time, recording-
anchored freshness wording, USGS attribution, aggregate windows/anomalies and the exact
`pipeline_run.json` SHA-256. Its version-1 MAD calculation and parameters are frozen for
deterministic artifact rebuilding and remain explicitly uncalibrated. `manifest.json` links both
files' hashes. Frontends must keep the
banner visible throughout replay and must not recompute freshness against the viewer clock; that UI
is not yet implemented. Hashes establish file integrity, not source authenticity. Capture and
verification logs document the actual local run, but raw Bronze input is subject to Kafka retention
and may no longer be available for independent reconstruction after it expires. This single
snapshot does not establish live-feed completeness, sustained operation or a full V1 release.

## Experimental live slice

Run from this checkout with Python 3.12. Set up the virtualenv and Kafka once:

```sh
python3 -m venv ~/.capy/work/venvs/livelens-b
~/.capy/work/venvs/livelens-b/bin/pip install -r requirements.txt
mkdir -p ~/.capy/work/livelens-data
docker compose up -d kafka
```

From the repository directory, run these in **three separate terminals**:

```sh
PYTHONPATH=src ~/.capy/work/venvs/livelens-b/bin/python -m livelens consumer --db "$HOME/.capy/work/livelens-data/silver.sqlite3"
```

```sh
PYTHONPATH=src LIVELENS_USER_AGENT='LiveLensBot/0.1 (https://github.com/GeeteshSingh)' ~/.capy/work/venvs/livelens-b/bin/python -m livelens source --source-db "$HOME/.capy/work/livelens-data/source.sqlite3"
```

```sh
PYTHONPATH=src LIVELENS_DB="$HOME/.capy/work/livelens-data/silver.sqlite3" LIVELENS_SOURCE_DB="$HOME/.capy/work/livelens-data/source.sqlite3" LIVELENS_USGS_POLL_DB="$HOME/.capy/work/livelens-data/usgs-poll.sqlite3" LIVELENS_CSV_STATE_DB="$HOME/.capy/work/livelens-data/csv-state.sqlite3" LIVELENS_KAFKA_BOOTSTRAP=localhost:9092 LIVELENS_DATA_MODE=live ~/.capy/work/venvs/livelens-b/bin/python -m uvicorn livelens.api:app --host 127.0.0.1
```

The consumer and source run continuously. Use `--limit 3` on the source for a finite smoke.
Verify `GET /health`, `GET /metrics/windows` and `GET /provenance` at `127.0.0.1:8000`.
Source waits for each Kafka acknowledgement before
reading the next frame. The consumer commits a broker offset after the SQLite transaction
persists either an accepted observation and minute count or bounded quarantine metadata.

The source persists the SSE cursor to its source database only after a broker acknowledgement,
resumes with `Last-Event-ID` after restart and retries disconnects, timeouts, 429 and 5xx with
bounded exponential backoff and jitter. Set `--source-db` to a durable per-source path; use a
single source process per endpoint/topic/state database. A broker acknowledgement followed by
checkpoint failure can produce a duplicate after restart. Replay depends on Wikimedia accepting
and retaining the cursor; the upstream replay window, complete datacenter coverage, and absence
of gaps have not been proved. A malformed/oversized frame increments a durable rejection counter
and stops at the last acknowledged cursor, requiring operator action; no raw pre-Bronze payload
is retained. Producer errors stop the process. Quarantine before Bronze, classifier integration,
state retention, and process-kill recovery have not been established. State is capped at 100,000 events and 100,000 quarantine entries;
reaching either cap stops consumption without committing that offset. SQLite is single-consumer
only. No automatic expiry is implemented: expiring deduplication state without a replay/late-event
boundary could count old redeliveries again. Never claim lossless, at-least-once end-to-end, or effectively-once based on the smoke test.
Raw Bronze retention is configured as a 24-hour eligibility window, not a deletion deadline.

Duplicate event IDs are compared using entity ID, event time, and a canonical payload digest
excluding only Wikimedia `meta.offset`, `meta.partition`, and `meta.topic`; other changes
are quarantined as identity conflicts. Existing databases created before this digest was added
cannot prove semantic equality for old rows: a redelivery of such a row is quarantined, not
silently discarded. Rebuild the projection from retained Bronze if this is unacceptable.

## API contract

- `/health`: existing `status: ok` and `scope: projection only` mean only that SQLite is readable;
  HTTP 503 means it is not. `overall_status` is `ok` only when broker metadata is reachable, a
  source acknowledgement is recent, and both record counts are below capacity; otherwise it is
  `degraded`. `components` exposes projection counts, capacities, latest ingest and check time;
  broker metadata reachability and check time; and last source acknowledgement, rejection count
  and last rejection time/reason. Broker status is `unknown` if not configured. Source status is
  `unknown` if unchecked, ambiguous, stale (>120 s), clock-skewed or unavailable. Recent source
  acknowledgement is not proof of current process liveness or feed completeness; `process_liveness`
  is always `unknown`. A broker metadata check does not prove topic delivery.
- `/metrics/windows`: `windows` has minute/count rows; additive metadata gives one-minute window,
  source-event-time basis, source ID and attribution. At most 1,440 rows are returned.
- `/limits`: process-local accepted and rejected request counts and configured budget.
  Every HTTP route, including health, shares a 120-request burst, refill of two requests per
  second, and at most eight in-flight requests; exhaustion returns 429, concurrency saturation
  returns 503, both with `Retry-After: 1`. Counters reset on restart. This is constant-memory and
  ignores forwarded client identifiers, but is not per-client fairness, authentication or a
  distributed rate limit. Use one API worker; multiple workers each have their own budget.
- `/metrics/anomalies?source=...`: rolling median absolute deviation (MAD) scores over at most
  1,440 **observed** minute windows, with a baseline of 5–20 earlier observed windows and a
  fixed absolute-score threshold of 3.5. This is an uncalibrated heuristic, not an alert or
  probability. Missing minutes are not filled with zeros; zero MAD and insufficient baseline
  are explicitly unscored. Late events may change previous results.
- `/classification?source=...`: instantaneous frozen-detector output from at most 1,000
  deduplicated Silver ingest timestamps, evaluated at request time. It is not a stable verdict
  or source-health signal; no EOF inference, hysteresis or classification history is applied.
  The confidence is an uncalibrated heuristic, not a probability. It does not control connections
  or broker offsets. Actual source arrivals removed by deduplication are not represented.
- `/provenance`: `mode` is `live`, `synthetic`, or `unspecified`, set only by `LIVELENS_DATA_MODE`.
  It is an **operator assertion**, not a verified property of the stored records. Replay status is
  `unknown`; no delivery guarantee is established. Attribution is included.

No endpoint returns raw events, editor names, cursor values or comments.

When the Silver writer opens a database, it creates a source/ingest-time index used by
`/classification`. Evidence in `evidence/api_query_2026-12-06.log` measures a
single-client synthetic 100,000-row classification workload after index creation, not cold
index migration, concurrent throughput, SSE fan-out, a full API benchmark or an SLA.

## USGS and CSV incremental support

With the Kafka consumer running, execute a single real USGS poll:

```sh
PYTHONPATH=src ~/.capy/work/venvs/livelens-b/bin/python -m livelens usgs --poll-db "$HOME/.capy/work/livelens-data/usgs-poll.sqlite3"
```

The persisted poll state enforces at least 60 seconds between request attempts, including after
failure and restart, when processes share that state file. It is a local policy based on USGS's
one-minute feed refresh, not a published hard rate limit. Do not run independent pollers with
separate state files for the same endpoint. A failed or partially produced snapshot can lose events
that disappear before the next poll; no completeness or at-least-once claim is made. The poll
state records each acknowledged item and exposes `/sources/usgs` when `LIVELENS_USGS_POLL_DB`
points to that state database. Invalid features reject the entire snapshot and count both the
invalid features and the observed batch as potentially unacknowledged. A failed publish records
the remaining observed items as potentially unacknowledged; a broker timeout can still have
delivered them. `unknown_loss_batches` counts batches whose loss is uncertain, **not lost events**.
`potential_unacknowledged_observations` is an upper bound only for observed failed batches, not
an upper bound on events that the source never exposed. Counters start at `counters_since`;
historical loss and feed completeness are unknown. An interrupted in-flight batch is exposed as
unresolved and is accounted atomically before the next permitted poll attempt. The state stores
no raw payloads and is bounded to eight endpoints; counter persistence failure stops processing.
Each feature's
original JSON byte slice is admitted before sending and acknowledged individually. `GET
/metrics/windows?source=usgs.earthquake.summary` returns source-separated observation counts,
not distinct earthquakes; updates to one entity count as separate observations. Silver latest-state
ties at equal USGS update times use lexicographically greatest event ID, a deterministic but
arbitrary tie-break, not a timestamp ordering claim.

Validate a **public-data-only** CSV locally without publishing it:

```sh
PYTHONPATH=src ~/.capy/work/venvs/livelens-b/bin/python -m livelens csv-check --file /path/to/public.csv
```

The CLI opens path components without following symlinks and opens the final descriptor nonblocking
before requiring a regular file; FIFOs and special files are rejected. The entire UTF-8 CSV is
validated before returning byte-exact row envelopes, with a 1 MiB file,
1,000 row, 64 column and 4,096-character field limit, strict quoting and consistent columns.
CSV has no universal magic signature; the check rejects NUL, BOM, disallowed control bytes and
invalid UTF-8 rather than claiming a conclusive file-type signature. CLI output is counts only;
`csv-check` does not publish or export user content.

**CSV publishing uses an immutable spool.** The trust boundary is file *content*: a CSV is read
once under bounds, strictly validated, and written to a digest-named spool file with `O_EXCL` and
mode `0600`. Only the publisher reads the spool, re-validates the bytes and re-derives deterministic
envelopes before sending. Broker endpoints are operator configuration from the environment or
compose and are never derived from, or influenced by, input. There is still **no local-only egress
enforcement**, so run this only against a broker the operator controls and expects to receive the
data: an earlier Docker `--internal` canary reached a host-gateway listener
(`evidence/csv_internal_network_probe_2026-12-06.md`).

Publish a public-data CSV with the consumer running:

```sh
PYTHONPATH=src ~/.capy/work/venvs/livelens-b/bin/python -m livelens csv-ingest \
  --file /path/to/public.csv --confirm-publish
```

With no path arguments the state database resolves to `LIVELENS_LOCAL_ROOT/csv-state.sqlite3`
(default root `~/.capy/work/livelens-local/<project>`), the spool to
`LIVELENS_LOCAL_ROOT/csv-spool`, and `LIVELENS_CSV_STATE_DB` is honoured for the state file when it
is set. Defaults are therefore absolute and outside the checkout. Any path — default or explicit —
that is relative, inside the working directory or inside a git work tree is refused before anything
is written, and the checkout keeps no CSV bytes (`scripts/verify_csv_default_paths.py`,
`evidence/csv_default_paths_2026-12-06.log`). The spool directory is `0700`, the spool file and the
state database `0600`.

Bounds are enforced before anything is written: 1 MiB file, 1,000 rows, 64 columns, 4,096-character
fields, strict CSV quoting, consistent column counts, UTF-8 only, and no NUL, BOM or disallowed
control bytes. A rejected file never creates a spool file or a batch; the reason code is counted in
`csv_rejects` and the CLI prints only a bounded reason (never a path, row or content). Zip or other
binary input fails the encoding/control-byte checks.

The spool is the only input to publishing. If the original file is edited or replaced after
spooling, the publisher still sends the spooled bytes under the pinned file mtime; identity
conflicts surface as a spool integrity error instead of silently changing IDs. Retrying the same
file re-sends the same rows and Silver deduplicates by stable row identity. Only the spool publisher
can emit `upload.csv`; every other caller of the shared producer is refused.

A rejected Wikimedia frame is counted in `source_state` (`rejected`, `last_reason`) and skipped so a
single malformed upstream event does not stop the source process; the cursor continues at the next
successfully sent frame, so a dropped frame is visible only through those counters and `/health`'s
`source.rejected_total`. `/health` also reports a `consumer` component (poll heartbeat, last message,
consecutive retriable errors) and degrades past 5 consecutive retriable errors or 30 s without a
poll.

A rejected source frame is counted in `source_state` and also mirrored onto
`livelens.quarantine.raw.v1` as `{schema_version, kind, source_id, reason_code, payload_sha256,
observed_at}` — a reason code and a digest, never the frame. The topic is capped at
`pipeline.MAX_QUARANTINE_RECORDS` (1,000) records per source process, after which only the counter
advances. `--quarantine-topic` selects the topic and accepts an empty value to disable mirroring.
Anything that reached Bronze is still quarantined row-by-row in Silver's `quarantine` table, so the
two records serve different stages rather than duplicating each other.

`/sources/csv` reports aggregate batch counts only. The batch-state object holds an exclusive advisory `flock` on the state database's own directory for
its lifetime, serializing cooperating owners of that state on this host; kernel exit releases it and a
later owner marks interrupted work uncertain. That is not a distributed lock. Batch
metadata and spool files are capped at 1,000 digests and fail closed at capacity. No web upload and
no CSV export exist. Rows with file mtime rather than a declared `time` remain excluded from
event-time windows.

## Synthetic pipeline replay

With local Kafka running, `PYTHONPATH=src python scripts/verify_pipeline_replay.py` sends two
synthetic USGS observations and one deliberate duplicate through Kafka, then consumes them with two fresh
groups and independent SQLite projections. It hashes sorted Silver identities, source-specific
window counts and USGS latest-state keys, excluding ingest/producer metadata, and requires equal
digests. This is labeled `PIPELINE_REPLAY` and `source=synthetic-usgs`; it does not prove live-feed completeness, replay beyond
Kafka retention, or exactly-once behavior under process crashes. Each run creates a one-hour
retention test topic; topics are not deleted automatically.

Reproduce the local broker integration suite with `LIVELENS_TEST_KAFKA=1 python -m unittest
discover -s tests`; it creates a uniquely named test topic with a one-hour retention setting.
The live smoke script creates a uniquely named Bronze topic with a 24-hour retention setting,
then stores three real events and prints counts only. Topics are not deleted automatically.
