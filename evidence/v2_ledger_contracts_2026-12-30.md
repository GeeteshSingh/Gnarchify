# Ledger contracts — what every counter counts (2026-12-30)

Scope: the pipeline laboratory (`#lab`, deterministic playground engine) and the workspace
readings (`#ws`, local runtime API). Each counter states its unit, its window and where its
value comes from; the two surfaces never share a number.

## Lab — per step (cumulative through the step)

| Counter | Unit | Boundary | Source |
|---|---|---|---|
| `collect` | record occurrences | every arrival seen by the source adapter up to this step | engine step spec |
| `store` | record occurrences | every arrival committed to the broker and Bronze | engine step spec |
| `clean` | record occurrences | every arrival validated and accepted | engine step spec |
| `analyse` | record occurrences | every accepted record aggregated into a closed window | engine step spec |
| `deliver` | record occurrences | every aggregated record served by the read-only API | engine step spec |
| `arriving` | record occurrences | arrivals in this step only (`records.length`) | engine step spec |
| `quarantined` (reconciliation) | record occurrences | cumulative arrivals rejected by validation | engine step spec |
| `validated` | record occurrences | `clean + quarantined` | derived |
| `pending` | record occurrences | `store − clean − quarantined`, floored at zero | derived |
| `received` (reconciliation) | record occurrences | the stored count at this step | derived |

Identity, checked at every step by `lab-snapshot.test.mjs`:
`received = accepted + quarantined + pending`, and `validated = accepted + quarantined`.

**Record state** (`recordStateAt`): arrivals are validated in arrival order. A record with
`arrivalIndex < validated` has a decided outcome (`accepted`, `quarantined` or `duplicate`); one
with `arrivalIndex < store` is `pending` at Clean; otherwise it is `arrived` at Collect. The
engine's fixture `outcome` is the eventual outcome and is never used as the current state.

**Occurrences, not identities.** Every count above is a count of record occurrences in arrival
order. Two occurrences that share an event id are two records; the second is `duplicate` once
validation reaches it. The lab never presents a downstream per-record path past Clean: Analyse
and Deliver report "not tracked" with the aggregate count the engine actually holds.

## Lab — Lumen

Lumen reads the same step object as the inspector: its evidence line quotes the stage metric
display and the reconciliation identity verbatim. It never adds a number the snapshot does not
hold.

## Workspace (`#ws`) — over a window

| Reading | Unit | Window | Source |
|---|---|---|---|
| Records in window | events | last N minutes, oldest first | `GET /api/metrics/windows` summed |
| Stored records | events | as of the last projection read | `GET /api/health · components.projection.event_count` |
| Throughput | events per minute | last N minutes | `GET /api/metrics/windows` |
| Freshness gap | minutes | gap between non-empty minutes in the window | derived from the same series |
| Quarantine held | rows | as of the last dead-letter read | `GET /api/v3/dead-letters` |

Every reading carries its own unit, window, source and scope, and says `not measured` when the
runtime has not answered — never zero.

## Runtime states

`not-configured` · `unreachable-no-reading` · `unreachable-stale-reading` · `connected` ·
`simulated` · `recorded`. A recorded run (`#ws?view=runs`) is always `recorded` and inherits no
runtime failure banner.
