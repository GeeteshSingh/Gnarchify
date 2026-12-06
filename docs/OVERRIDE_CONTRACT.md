# Classification override contract

An override changes the **reported** workload label for one source, with an audit trail. It is an
operator statement, not a detector output. It never opens, closes or reconfigures a source
connection, never touches broker offsets, never rewrites or deletes a record, and never changes what
Silver or Gold store. Only the label that `/classification` returns moves.

## Store

A separate SQLite file named by `LIVELENS_OVERRIDE_DB`, created `0600` inside a `0700` directory.
When the variable is unset, both endpoints answer `503` and `/classification` returns the computed
label, so an override can never be silently invented or silently ignored.

Two triggers make the table append-only at the storage layer:

```sql
CREATE TRIGGER overrides_append_only_update BEFORE UPDATE ON classification_overrides
  BEGIN SELECT RAISE(ABORT, 'classification overrides are append-only'); END;
CREATE TRIGGER overrides_append_only_delete BEFORE DELETE ON classification_overrides
  BEGIN SELECT RAISE(ABORT, 'classification overrides are append-only'); END;
```

Each entry also carries `prev_sha256` (the previous entry's digest for that source, or 64 zeros) and
`entry_sha256` over `{id, source, actor, reason, from_label, to_label, recorded_at, prev_sha256}`. A
read recomputes the chain and reports `chain_valid`, so an entry edited or removed by other means is
detectable even though the API itself cannot modify history.

## Write

`POST /classification/override`

```json
{"source": "usgs.earthquake.summary", "actor": "operator-id", "reason": "known upstream fault",
 "from_label": "MICRO_BATCH", "to_label": "STREAMING"}
```

| field | rule |
|---|---|
| `source` | required; one of `wikimedia.recentchange`, `usgs.earthquake.summary`, `upload.csv` |
| `actor` | required, non-blank, ≤64 characters, no control characters |
| `reason` | required, non-blank, ≤500 characters, no control characters |
| `from_label` | optional; one of `STREAMING`, `MICRO_BATCH`, `BATCH`, `UNKNOWN`, or `null` |
| `to_label` | one of the four labels to set, or `null` to **clear** |

`recorded_at` is always the server clock; a client-supplied timestamp is not accepted, because an
audit trail that lets the writer choose its own time is not an audit trail.

Responses: `201` with `{"entry": {...}, "current": {...}|null}`, `422` with a bounded reason for a
validation failure, `409` when the log is full for that source, `503` when the store is not
configured. Error text repeats the rule, never the rejected value.

## Read

`GET /classification/override?source=…`

```json
{"source": "...", "current": {"label": "STREAMING", "actor": "...", "reason": "...",
  "recorded_at": "...", "from_label": "...", "entry_sha256": "..."} | null,
 "cleared_at": null, "history": [ ... ], "history_entries": 2, "capacity_per_source": 200,
 "append_only": true, "chain_valid": true,
 "scope": "reported label only; overrides never touch source connections, broker offsets or records"}
```

`current` is `null` when nothing was ever written or when the newest entry is a clear. `history`
carries every entry in order, so a clear is visible rather than erased.

## Precedence

`/classification` reports the override label when one is active, with
`override_applied: true`, `computed_label` still showing the detector's own answer, and the override
metadata under `override`. With no active override it reports `override_applied: false` and
`computed_label` equal to `label`. The detector is always evaluated, so the computed answer that was
overridden stays observable.

The label also carries a limitation line stating that the reported label is an operator override and
not a detector output.

## Bounds

- 200 entries per source, 8 sources; the write that would exceed either limit is refused with `409`
  and nothing is written. History is never rotated or compacted, so the bound is on retained audit
  entries, not on time.
- Both endpoints pass through the same per-process request budget as every other route, and the write
  touches exactly one SQLite file with a single indexed `BEGIN IMMEDIATE`.

## Non-guarantees

An override is not a data-quality signal and does not imply the source is healthy: `/health` and
`/health/snapshot` ignore it entirely. It does not change stored records, window counts, anomalies or
provenance. It cannot make a failing source pass, and clearing it never fabricates history.
