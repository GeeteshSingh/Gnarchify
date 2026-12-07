# Ingestion control contract (`livelens.ingest-control/1`)

Status: implemented in this branch. Audience: the dashboard/UI thread and any client of the
control plane. Additive: it adds routes and one durable store; it changes no existing route or
response shape.

The control plane lets an operator configure, validate, preview, start, pause, resume and
disconnect real source adapters from the browser, and read pipeline-level state. Every mutation is
idempotent and returns a clear JSON error body. Every read is served with `Cache-Control: no-store`
so the UI never renders a stale pipeline.

## Durable store

Source configurations live in a SQLite database beside the other project state. Path comes from
`LIVELENS_SOURCES_DB`; when unset the API uses `<LIVELENS_LOCAL_ROOT>/sources.sqlite3`
(default `~/.capy/work/livelens-local/<project>/sources.sqlite3`). The store is created on first
use and on startup provisioning.

Two tables:

- `sources(id TEXT PK, kind TEXT, config TEXT json, enabled INTEGER, created_at TEXT, updated_at TEXT)`
- `source_stats(id TEXT PK, state TEXT, last_error TEXT, records_ingested INTEGER,
  last_event_at TEXT, pid INTEGER, started_at TEXT, updated_at TEXT)`

Deleting a configuration removes the `sources` row and its `source_stats` row. It **never** deletes
ingested data (Bronze records, projection rows, spool files) unless the caller explicitly passes
`purge_data=true`, and then only the adapter's own spool/scratch state is eligible — stored
Bronze/projection data is out of scope and is never purged by this API.

`records_ingested` and `last_event_at` are written by the adapter worker process as it publishes;
they are per *configured source id*.

## Source kinds and configuration

| kind | `config` fields | notes |
|---|---|---|
| `wikimedia.recentchange` | `endpoint` (https URL, default the Wikimedia SSE stream), `user_agent` (required, single line, ≤256 chars) | SSE stream |
| `usgs.earthquake.summary` | `endpoint` (https URL, default the USGS all-hour GeoJSON feed), `poll_interval_seconds` (integer ≥ 60) | rate-limited poll, one upstream request per interval |
| `upload.csv` | `digest` (server-assigned sha256), `filename`, `rows`, `spool_dir` | created by `POST /uploads/csv`, not hand-built |

`generic.url` is **not implemented** in this version. Adding it changes the Bronze `source_id`
enum and every downstream consumer (Silver, detector, UI filters), which is an ADR-level change;
it is reported as unsupported rather than shipped unsafely.

`config_summary` in responses never contains secrets: a User-Agent is reported as
`user_agent_set: true` only; no query strings or credentials are echoed.

## Lifecycle state

`state ∈ {inactive, connecting, running, paused, failed, unknown}`.

- `inactive` — configured, adapter process not running (fresh, or after disconnect).
- `connecting` — process spawned, no successful upstream cycle reported yet.
- `running` — process alive and has published at least one record since start.
- `paused` — process stopped on request; cursor/spool retained; resumable.
- `failed` — the last adapter cycle raised; `last_error` says why.
- `unknown` — stats store unreadable or the recorded pid is gone (reconciled on startup).

Lifecycle transitions are driven by a **real subprocess per running source**, not a flag. `pause`
and `disconnect` stop the process; `resume`/`start` spawn a new one. Idempotency:

- `start` on a running/connecting source → 200, no second process.
- `pause` on a paused/inactive source → 200, no error.
- `resume` on a running source → 200, no-op; on inactive → starts.
- `disconnect` on any state → stops the process, ends at `inactive`.
- `DELETE` twice → second returns 404 with a body naming the id as not found.

## Endpoints

All paths are rooted at the API (`/api` is stripped by the dashboard proxy). Responses are JSON.
Errors use `{"error": {"code": "<CODE>", "detail": "<human sentence>", "field": "<optional>"}}`
with a matching 4xx/5xx status. Reads send `Cache-Control: no-store`.

### `GET /sources`
`200` → `{"schema":"livelens.ingest-control/1","sources":[<source>...]}`
where each `<source>` is:

```json
{
  "id": "0b6f…",
  "kind": "wikimedia.recentchange",
  "enabled": true,
  "state": "running",
  "config_summary": {"endpoint": "https://stream.wikimedia.org/v2/stream/recentchange", "user_agent_set": true},
  "last_error": null,
  "records_ingested": 128,
  "last_event_at": "2026-12-07T09:30:00.000Z",
  "created_at": "…",
  "updated_at": "…"
}
```

### `POST /sources`
Body `{"kind": <kind>, "config": {…}, "enabled": true}`. Validates kind and config.
`201` → `{"id": "<uuid>", "source": <source>}`.
`422` → `{"error":{"code":"E_INVALID_CONFIG","detail":"…","field":"config.endpoint"}}`
(duplicate identical config → `200` with the existing id; `"deduplicated": true`).

### `PATCH /sources/{id}`
Body may contain any of `config` (supported fields only), `enabled`.
`200` → `{"source": <source>}`; unknown id → `404` `E_NOT_FOUND`.

### `POST /sources/{id}/validate`
Performs one bounded, real connectivity/parse check against the upstream (≤5 s, one request for
poll kinds; one framed read for SSE). `200` →
`{"ok": true|false, "detail": "<sentence>", "checked_at": "…"}`. Never mutates the source.

### `POST /sources/{id}/preview`
Returns a bounded real sample: at most **5** records, one request, seconds-long timeout.
`200` → `{"ok":true,"records":[<sample>…],"count":<n>,"truncated":true|false,"detail":"…"}`.
`<sample>` for wikimedia/usgs: `{"event_time","entity_id_digest","bytes"}`; for csv:
`{"row","digest"}`. No full payloads, no secrets. Upstream failure → `200` with `ok:false` and a
`detail`, so the UI shows why.

### `POST /sources/{id}/start` | `/pause` | `/resume` | `/disconnect`
`200` → `{"source": <source>}`. Spawns/stops the adapter process as documented above.

### `DELETE /sources/{id}?purge_data=false`
Refuses to purge unless `purge_data=true` *and* the adapter is not running (else `409`
`E_SOURCE_RUNNING`). Without `purge_data`, removes only the configuration and stats row.
`200` → `{"removed": true, "id": "…", "purged": false, "data_retained": true}`.

### `POST /uploads/csv`
`multipart/form-data` with field `file`. Applies the existing bounds (size, UTF-8, CSV magic/schema,
CSV-injection-safe, no symlinks) by reusing `livelens.csv_ingest.spool_csv`. On success creates a
`upload.csv` source pointing at the immutable spool and returns `201` →
`{"id": "<uuid>", "source": <source>}`. Oversize/wrong type/invalid → `422`
`{"error":{"code":"E_UPLOAD_REJECTED","detail":"…"}}`. Body size is capped before parsing.

### `GET /ingest/state`
Pipeline-level state for the UI:

```json
{
  "schema": "livelens.ingest-control/1",
  "data_mode": "live|replay|idle",
  "data_mode_source": "explicit|derived",
  "broker": {"reachable": true, "scope": "broker metadata only", "checked_at": "…"},
  "topic": {"name": "livelens.bronze.raw.v1", "present": true},
  "registry": {"reachable": true|false|null, "checked_at": "…"},
  "consumer": {"running": true|false|null, "reason": "…|null", "last_heartbeat_at": "…|null"},
  "sources": [{"id":"…","kind":"…","state":"running","records_ingested":128,"lag":null}],
  "provisioning": {"registry_ready": true, "topic_ready": true, "detail": "…"},
  "generated_at": "…"
}
```

`data_mode` is always one of `live|replay|idle` — never `unspecified`. It is `explicit` when
`LIVELENS_DATA_MODE` is set to `live|replay`; otherwise it is `derived` (`live` if any source is
`running`/`connecting`, else `idle`). `lag` is `null` where the adapter cannot measure it.

## Startup provisioning

On API startup (`GET /ingest/state.provisioning`) the server ensures the sources registry exists and,
when the broker is reachable, creates the Bronze topic if missing (`livelens.bronze.raw.v1`,
3 partitions, replication 1). If the broker is unreachable it reports exactly what is missing and
how to fix it (`topic_ready:false`, `detail`), and the app still starts. It sets `data_mode`
explicitly as above.

## Bounds and safety

- Upstream reads are bounded: one request, size cap, seconds-long timeout, and no unbounded
  polling (USGS ≥ 60 s between requests, enforced by `PollState`; SSE respects the cursor).
- Untrusted upstream bytes are validated by the existing contract before publishing; failures are
  quarantined/counted, never silently dropped.
- The API never shells out with interpolated input; the worker is launched with an explicit argv
  from the stored config.
- `Cache-Control: no-store` on every control-plane read.

## Publish batches and stalled recovery

CSV (`upload.csv`) publishing is tracked per digest in `csv_batches` (`publishing` → `complete` or
`failed`). A batch that stays in `publishing` for longer than **900 s (`PUBLISH_STALE_SECONDS`,
15 minutes)** is *stalled*: `/ingest/state` and `/health/snapshot` name it (digest, source, start
time, age, acknowledged/total) instead of reporting a generic amber, and the server marks it
`failed` with the reason `publish stalled for more than 900 s; marked failed`. Nothing ingested is
ever deleted.

`POST /sources/{id}/publish/{action}` (`action` ∈ `retry`, `abandon`) is the authorised per-source
recovery:

- `retry` reopens the batch as `publishing` and spawns the adapter again (deterministic
  envelopes make this idempotent).
- `abandon` marks the batch `abandoned`, clears its uncertainty counter, and clears the health
  amber; already-ingested records are retained.

`422 E_UNSUPPORTED` for non-CSV sources; `409 E_NO_BATCH` when there is no publishing or failed
batch for that source.
