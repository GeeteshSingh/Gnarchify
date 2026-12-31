# QA #2 read contention — measured numbers (2026-12-31)

Runtime: fresh local root `rc7` (API 8153, Kafka 9200, Wikimedia SSE, live ingestion), commit
`72c21d8` + the read-path changes on top. All numbers from this device.

## What the contention is

The projection is a rollback-journal SQLite file. Sampled every ~80 ms for 12 s while the consumer
ingested: **131 of 159 read attempts (82 %) found the database locked** — the consumer commits per
record with `synchronous=FULL`, so a reader and the writer exclude each other most of the time.

## Read path before vs after (same live database, interleaved, 60 samples each)

| Read path | fail | p50 | p95 | p99 | max |
|---|---|---|---|---|---|
| before: one `sqlite3.connect(timeout=5.0)` per read | 10/60 (17 %) | 1632 ms | 5266 ms | 8937 ms | 8937 ms |
| after: bounded retry (`readpath.py`, 6 attempts, 0.15 s wait, ~1.7 s budget) | 17/60 (28 %) | 682 ms | 1696 ms | 1711 ms | 1711 ms |

The bounded retry trades a slightly higher give-up rate for a hard latency ceiling (p99 8.9 s → 1.7 s)
and an honest `503` with `Retry-After: 1` instead of a stall or an unhandled 500.

## HTTP after the change (4 endpoints, 25 rounds over ~100 s, live ingestion)

| Endpoint | 200 | 503 | p50 | p95 | max |
|---|---|---|---|---|---|
| `/health` (three reads merged into one statement) | 25/25 | 0 | 626 ms | 1872 ms | 2451 ms |
| `/v3/dead-letters` (was an unhandled 500) | 24/25 | 1 | 302 ms | 981 ms | 1679 ms |
| `/metrics/windows` | 23/25 | 2 | 228 ms | 679 ms | 1680 ms |
| `/ingest/state` | 25/25 | 0 | 401 ms | 1252 ms | 1924 ms |

3 of 100 requests returned 503 (all with `Retry-After: 1`), none returned 500. QA #2 measured 8/53
`/health` 503s, latency up to 11.6 s and one unhandled 500 on `/v3/dead-letters` on `721359b`.

## What this does not fix — and why

A healthy runtime under live ingestion still sees occasional `503`s because **82 % lock duty** leaves
too few gaps for a rollback-journal reader. The only fix that removes the contention rather than
bounding it is `PRAGMA journal_mode=WAL` on the projection (readers never block the writer and the
writer never blocks readers; one pragma, same single writer, same file). That is backlog item V2-01
and needs the founder's sign-off, so it was not done here. The frontend is honest in the meantime:
the probe retries three times on a short backoff before it concludes anything, readings keep the
last good value, and a `503` never renders the local-setup screen.
