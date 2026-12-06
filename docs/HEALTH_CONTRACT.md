# Health snapshot contract (`livelens.health/1`)

Read-only, typed status for the Pipeline Health UI. Every status is derived from a probe executed
for that snapshot, or replayed from a recorded snapshot. Nothing is computed from timers, uptime,
process names or "last seen" bookkeeping. No secrets, no raw payloads, no personal data and no log
bodies appear anywhere in the document.

## Endpoint

`GET /health/snapshot` — the only consumer is the dashboard. It shares the API's bounded request
budget, performs at most one broker metadata call (2 s timeout), a handful of `COUNT` queries against
read-only SQLite connections, and one optional HTTP probe. It never reads event rows, payloads or
quarantine digests.

`/health` remains unchanged for existing consumers.

The `api` component reports the request budget as `remaining`, `capacity`, `inflight`, `max_inflight`
and `rate_rejected`, and turns amber only when the measured `remaining` token count is zero. With no
budget attached (direct library use) those metrics are absent rather than invented.

`LIVELENS_DATA_MODE=replay` is accepted by the supervisor (`scripts/local_up.py`), so a run can be
started in replay mode; the snapshot then follows the replay rules below.

## Document shape

```json
{
  "schema": "livelens.health/1",
  "mode": "live",
  "generated_at": "2026-12-06T04:10:00.000Z",
  "overall": {"status": "green", "basis": "worst component status",
              "counts": {"green": 4, "amber": 0, "red": 0, "grey": 5}},
  "components": [
    {"id": "silver", "kind": "projection", "status": "green", "basis": "probe",
     "observed_at": "2026-12-06T04:09:59.900Z",
     "freshness_deadline": "2026-12-06T04:10:59.900Z",
     "check": {"result": "pass", "reason": "projection readable"},
     "dependency_impact": {"affected": [], "reason": null},
     "metrics": {"event_count": 366, "quarantine_count": 0},
     "evidence_ref": "probe:sqlite:LIVELENS_DB"}
  ],
  "topology": {
    "nodes": [{"id": "bronze", "kind": "topic", "status": "green"}],
    "edges": [{"from": "bronze", "to": "silver", "kind": "data", "label": "consumed records"},
              {"from": "silver", "to": "kafka", "kind": "control", "label": "consumer group offsets"}]
  },
  "limits": {"derivation": "...", "dependency_rule": "...", "isolation_rule": "...",
             "freshness": "...", "not_monitored": "...", "overall_rule": "...",
             "no_delivery_guarantee": true}
}
```

`basis` is `probe` for a live observation and `recorded` in replay mode. `evidence_ref` names the
probe that produced the observation (`probe:sqlite:LIVELENS_DB`, `probe:kafka:metadata`,
`probe:http:LIVELENS_APICURIO_URL`, …) — an environment variable name, never a filesystem path.

## Component ids

| id | kind | probe | observation time |
|---|---|---|---|
| `source:wikimedia.recentchange` | source | `source_state` row in `LIVELENS_SOURCE_DB` | last acknowledgement |
| `source:usgs.earthquake.summary` | source | `polls` row in `LIVELENS_USGS_POLL_DB` | last poll attempt |
| `source:upload.csv` | source | `csv_batches` in `LIVELENS_CSV_STATE_DB` | newest batch file mtime |
| `kafka` | broker | broker metadata | probe time |
| `bronze` | topic | metadata for `livelens.bronze.raw.v1` | probe time |
| `dlq` | topic | metadata for `livelens.quarantine.raw.v1` | probe time |
| `silver` | projection | `events`/`quarantine` counts in `LIVELENS_DB` | probe time |
| `gold` | projection | `minute_counts`/`source_counts` | newest aggregate window |
| `schema_registry` | dependency | optional `LIVELENS_APICURIO_URL` | probe time |
| `api` | service | this request answering, SQLite self-check, budget | probe time |
| `dashboard` | client | none | never |

A source component exists only when its state database is configured, so nothing is invented for a
source that this deployment does not run.

## Status rules

- **green** — the component's own check passed, the observation is within its freshness deadline,
  and its data is not degraded.
- **red** — the component's own check failed (`check.result = "fail"`). Only a direct failure of
  that component produces red.
- **amber** — the component's own check passed, but a red or amber dependency was propagated to it
  (`dependency_impact.affected` names it and `reason` explains it), or its own data is degraded
  (quarantine at capacity, a running consumer below threshold errors, failed or unresolved CSV
  batches, a missing topic on a live broker, an in-flight USGS poll).
- **grey** — unknown: no probe configured, no observation recorded yet, the observation is older
  than its freshness deadline, the component is not monitored (`dashboard`), or the status was not
  recorded in a replay artifact.

Rules that must not be broken:

1. A green status always comes from a fresh passing check. A stale pass becomes grey, never green.
2. Dependency impact marks dependants amber; it never marks them red. An upstream failure is not
   evidence that a downstream process died.
3. Each source is probed independently. One source's red status never appears in another source's
   component.
4. Components with no configured probe are grey, never green.

## Freshness deadlines

| component | seconds |
|---|---|
| source (Wikimedia stream) | 120 |
| source (USGS poll) | 3600 |
| source (CSV upload) | 86400 |
| kafka | 30 |
| bronze, dlq | 60 |
| silver | 60 |
| gold | 300 |
| schema_registry | 120 |
| api | 30 |
| dashboard | none |

`freshness_deadline` is emitted as an absolute timestamp so the UI can grey a component between
polls without computing anything itself.

## Overall status

`red` if any component is red, else `amber` if any is amber, else `green` when at least one
component is green, else `grey`. Grey components do not vote: an unconfigured schema registry or an
unmonitored dashboard must not make a working pipeline look degraded. `overall.counts` is provided so
the UI can show the real distribution.

## Topology

Nodes are components. Edges are typed:

- `data` — records or derived data move this way: `source:* → bronze`, `source:* → dlq`,
  `bronze → silver`, `silver → gold`, `silver → api`, `gold → api`, `api → dashboard`.
- `control` — configuration, offsets or hosting relationships: `kafka → bronze`, `kafka → dlq`,
  `silver → kafka` (consumer group offsets).

The UI must render `control` edges differently from `data` edges; a control dependency does not
imply data loss when it fails.

## Replay mode

With `LIVELENS_DATA_MODE=replay`, the snapshot is built only from the recording at
`LIVELENS_HEALTH_SNAPSHOT`:

- no probe runs at all;
- a component present in the recording is reported with its recorded status **exactly as recorded**:
  dependency impact is not recomputed, because recomputing it would present a new judgement as
  recorded history. `basis: "recorded"` and `evidence_ref: replay:LIVELENS_HEALTH_SNAPSHOT` say so;
- a component missing from the recording, or every component when no recording is configured,
  is `grey` with reason `not recorded in the replay artifact`;
- `replay.recorded` and `replay.reason` state what happened, so the UI can label the panel as
  historical.

A replay snapshot is never presented as live health.

## Non-guarantees

The snapshot reports observations, not delivery guarantees. A green `bronze` means the topic exists
and the broker answered, not that records are flowing; `silver` green means the projection is
readable within capacity, not that every upstream record arrived. Source process liveness and
completeness remain unknown, as `/health` already states.
