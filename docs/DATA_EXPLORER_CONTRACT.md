# Data Explorer contract (V1, additive)

Status: implemented. Scope: read-only views of the local projection exposed by `src/livelens/explore.py`
and registered in `src/livelens/api.py`. Nothing in this contract writes to a source, a broker offset or
the projection; the API opens the projection in SQLite `mode=ro`.

## Tiers

| Tier | Backing store | Semantics | Text search |
|---|---|---|---|
| `bronze` | `events` | Raw envelopes as observed: one row per admitted record before entity-level deduplication. | yes (`entity_id`, `event_id`) |
| `silver` | `events` grouped by `(source_id, entity_id)` | Deduplicated, validated latest state: one row per entity. | yes (`entity_id`) |
| `gold` | `minute_counts` + `source_counts` | Aggregates only: counts per event-time minute, no record identity. | no (no text column) |

Honest limits:

- The read-only projection persists **envelope metadata only** (`event_id`, `entity_id`, `source_id`,
  `event_time`, `ingest_time`, `payload_sha256`, `semantic_sha256`). Payload bytes live in Bronze on the
  broker, not in this database, so the Bronze tier cannot show raw payload text.
- Gold has no free-text column, so `q` on `gold` is refused with `422` rather than silently ignored.
- Silver/Gold fields that do not exist in the projection are not invented. There is no per-field payload
  projection (for example a USGS `place` or magnitude column); those would require a new persisted column.

## Routes

### `GET /explore/tiers`

Row counts per tier and per source, plus tier semantics and searchability.

```json
{"tiers":[{"id":"bronze","label":"Bronze","semantics":"…","row_count":270,
           "sources":[{"source":"upload.csv","row_count":270}],
           "searchable":true,"columns":["event_id","…"]}],"measured_ms":0.41}
```

### `GET /explore/{tier}`

Query parameters:

| Name | Rule |
|---|---|
| `source` | Optional. One of `wikimedia.recentchange`, `usgs.earthquake.summary`, `upload.csv`; anything else is `422`. |
| `from`, `to` | Optional RFC 3339. If omitted the window defaults to 30 days ending at the newest stored time, so a query is never unbounded. `from > to` is `422`. |
| `q` | Optional, at most 100 characters, matched case-insensitively with `LIKE` against the tier's text columns. Refused with `422` on `gold`. |
| `cursor` | Opaque base64 keyset cursor returned by the previous page. Invalid cursors are `422`. |
| `limit` | 1–100, default 50. Values outside the range are `422`, never clamped. |

The response carries `rows` as objects keyed by `columns`, an exact `total`, `next_cursor`, the effective
`from`/`to`, and `measured_ms` (server-side query time). Ordering is deterministic keyset order, so pages
never duplicate or skip a row while the underlying data is unchanged.

### `GET /explore/{tier}/schema`

Column `name`, `type` and a one-line `description`, plus the tier semantics and searchability.

### `GET /explore/{tier}/export.csv`

Same filters, no cursor. `limit` is 1–5000 (default 50); larger values are `422`. Responses include
`X-Livelens-Rows`, `X-Livelens-Truncated` and `X-Livelens-Limit`. The cap is applied by asking for
`limit + 1` rows and reporting `truncated` when the extra row exists, so the flag is exact.

CSV encoding is bounded and injection-safe: cells are RFC 4180 quoted by `csv.writer`, and any text cell
whose first character is `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'` so a spreadsheet
treats it as text. Numeric and timestamp columns are unaffected.

## Measured behaviour

Measured on 2026-12-07, `opstree-Latitude-3410`, Python 3.12.3, 270 ingested rows in
`~/.capy/work/explorer-demo.sqlite3` (see `evidence/explorer_harness_2026-12-07.log`):

- A typical page (`/explore/bronze?limit=50`, 50 rows of 270): server query time 0.75 ms,
  end-to-end HTTP 4.7–5.8 ms across three runs.
- Full export (`limit=5000`, 270 rows): 8.0–11.4 ms end to end.
- Browser harness: 6 UI pages, 270 distinct rows, no duplicates or gaps; export row count 270 equals the
  reported total; truncation flag `false`.

## Refusals

| Condition | Status |
|---|---|
| Unknown tier | `404` |
| Unknown source, bad timestamp, `from > to`, invalid cursor, limit out of range, `q` on `gold` | `422` |
| Projection missing or unreadable | `503` |
