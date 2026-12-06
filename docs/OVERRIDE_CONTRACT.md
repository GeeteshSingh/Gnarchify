# Classification override contract

An override changes the **reported** workload label for one source, with an audit trail. It is an
operator statement, not a detector output. It never opens, closes or reconfigures a source
connection, never touches broker offsets, never rewrites or deletes a record, and never changes what
Silver or Gold store. Only the label that `/classification` returns moves.

## Store

A separate SQLite file named by `LIVELENS_OVERRIDE_DB`, created `0600` inside a `0700` directory.
When the variable is **unset**, no override exists: `/classification` returns the computed label with
`override_applied: false`, and the two override routes answer `503` because there is nothing to write
or read.

When the variable is **set but the store cannot be opened or read**, `/classification` answers `503`
with `override store unavailable` rather than returning the computed label. A broken store and "no
override" are different states, and collapsing them would hide a fault.

When the store is readable but its history fails verification, `/classification` answers `503` with
`override history integrity check failed` and never applies the recorded label. Detection without
effect is not a guarantee: a tampered store takes the reporting route down rather than letting a
possibly-forged override through. `GET /classification/override` still returns the history with
`chain_valid: false` so the operator can see what broke.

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
| `source` | required; exactly one of `wikimedia.recentchange`, `usgs.earthquake.summary`, `upload.csv` — an unknown value is refused before a per-source slot is created |
| `actor` | required, non-blank, ≤64 characters, no control characters |
| `reason` | required, non-blank, ≤500 characters, no control characters |
| `from_label` | optional; one of `STREAMING`, `MICRO_BATCH`, `BATCH`, `UNKNOWN`, or `null`. It is **not trusted**: when present it must equal the label `/classification` computes at write time, and a mismatch is refused with `409` naming the computed label so the operator can re-read and retry. When absent the server derives it |
| `to_label` | one of the four labels to set, or `null` to **clear** |

`recorded_at` is always the server clock; a client-supplied timestamp is not accepted, because an
audit trail that lets the writer choose its own time is not an audit trail.

The entry records the **computed** label as `from_label`, not whatever the client claimed, so the
chain never carries an assertion the server could not verify. A chained override therefore reads
`from_label = <computed label>` even while an earlier override is still the reported label; the
reported label is visible in the history, which is why the history is append-only.

A write is refused outright when the stored chain does not verify: the read returns `chain_valid:
false`, the write returns `503 override history integrity check failed`, and nothing is appended. An
override added to a broken chain could never be verified, so the store must be repaired first.

Responses: `201` with `{"entry": {...}, "current": {...}|null}`, `422` with a bounded reason for a
validation failure, `409` when the log is full for that source or when `from_label` disagrees with
the computed label, `503` when the store is not configured or its history does not verify. Error
text repeats the rule and, for a `from_label` mismatch, the authoritative computed label; it never
repeats the rejected value.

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

## `/classification` document fields

A `200` response always carries the same fields, in every state including an empty projection:

| field | meaning |
|---|---|
| `label` | the reported label (the override label when one is active) |
| `computed_label` | the detector's own answer, always present |
| `sample_size` | number of deduplicated observations the detector saw; `0` when there are too few or none |
| `sample_limit` | ceiling on observations read (`1000`) |
| `override_applied` | `true` only when an override is in force |
| `override` | the active override entry; present only when `override_applied` is `true` |
| `reason`, `raw_confidence`, `confidence_basis`, `evaluated_at`, `classification_kind`, `stability`, `observation_basis`, `limitations` | unchanged detector reporting |

Non-`200` responses carry only `{"detail": "..."}`: `503` when the projection or the override store is
unavailable or its history does not verify, and `429`/`503` from the request budget. A client must
check the status code before reading fields, because a budget denial has no classification document
at all. This is why tests assert the field is present rather than indexing it blindly.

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
