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

- Bronze remains **identity and timing only** (`event_id`, `entity_id`, `source_id`, `event_time`,
  `ingest_time`, `payload_sha256`, `semantic_sha256`). Payload bytes live in Bronze on the broker, not in
  this database, so the Bronze tier cannot show raw payload text and does not show display fields.
- Gold has no free-text column, so `q` on `gold` is refused with `422` rather than silently ignored.
- Silver carries a bounded, sanitised display projection (below), not raw payloads and not an arbitrary
  per-field projection. A field outside the allow-list is not available in any tier.

## Sanitised display fields (Silver)

The Silver tier keeps one row per entity and adds the latest record's display fields. They live in a
separate `event_display` table in the same SQLite file, so the `events` table keeps its existing shape
and older databases remain readable without migration writes.

| Source | Persisted fields | Bound |
|---|---|---|
| `wikimedia.recentchange` | `page_title`, `namespace`, `change_type`, `bot`, `minor`, `comment` | each text field 200 chars; flags as `true`/`false` |
| `usgs.earthquake.summary` | `place`, `magnitude`, `magnitude_type`, `depth_km`, `alert` | `place` 200 chars; magnitude and depth rounded to three decimals |
| `upload.csv` | `csv_columns`: the uploader's own header names with row cells | first 8 columns; names 48 chars, cells 200 chars |

Every stored string is stripped of control characters and collapsed whitespace before truncation.
CSV cells whose first character is `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'`
at extraction time, exactly as the CSV export does, so a stored value can never execute as a formula.
A missing field is stored as absent (not as `""`); the API returns `null` and the UI renders
`not provided`. A record whose display extraction fails is still ingested; it simply has no display
row.

The CSV adapter adds a bounded, URL-safe base64 header token to the row's `producer.cursor`
(`...;header=<token>`), because a CSV row payload contains the row bytes only. Bronze still stores
no display projection; this token is adapter metadata within the existing 1,024-character cursor
field.

Re-deriving display fields for rows ingested before this change is not attempted: it would require
re-reading the broker and re-parsing every payload. Older rows therefore list and export normally
with the display columns set to `null` (`not provided`) instead of an empty string.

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

### `GET /explore/{tier}/record/{key}`

One bounded record. `key` is a `sha256:…` identity: `event_id` for `bronze`, `entity_id` for
`silver` (the latest observation). `gold` has no record identity and returns `422`; a malformed key
returns `422`; a key that matches no record returns `404`. The response carries identity and timing
plus `fields`: only that source's allow-listed display fields, each as `{name,label,type,value}`.
Raw payload bytes are never returned.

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

After adding the display subset (2026-12-07), the same harness was rerun against 16 rows ingested
live from all three sources (`evidence/explorer_fields_harness_2026-12-07.log`): each source shows
at least one populated allow-listed field, the detail route returns sanitised fields only, the
Silver export carries all 12 display columns, and no horizontal document overflow appears at 390 px.
