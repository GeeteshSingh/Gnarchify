# Playground scenarios — deterministic reference (GNAR-35)

The playground at `#playground` is a client-only, seeded simulation. It never calls the API, needs no
Docker, Kafka, account or credential, and every surface carries a SIMULATION chip. This page is the
reference for what each scenario contains; the engine is `frontend/src/playground/scenarios.ts`.

## Rule

- A step advances only on Play, Resume or Step forward. Reset returns to step 1.
- The same scenario and step always produce the same records, counts and states: a seeded mulberry32
  generator replaces `Math.random`, and `frontend/scripts/playground.test.mjs` asserts deep equality
  between two builds of every scenario.
- Records are `RECORDED` with their `evidence/captures/…` provenance, or `SYNTHETIC` with no
  provenance and the reason code that rejected them. A synthetic record is never presented as real.
- Counts and states are fabricated; they are labelled `simulated` in every stage card.

## Stages and semantic states

| Stage | Technology | Plain-language purpose |
|---|---|---|
| Collect | Source adapters | Pull events from a source and pass every one on, including the bad ones. |
| Store | Kafka and Bronze | Keep each raw payload unchanged on the broker and in Bronze. |
| Clean | Silver | Parse, validate and deduplicate; quarantine bad rows with a reason. |
| Analyse | Gold | Aggregate accepted records into time windows and score them. |
| Deliver | API and dashboard | Serve read-only aggregates and the evidence behind each state. |

States: **green Working**, **amber Degraded** (affected through its input, still functioning), **red
Failed** (direct failure only), **grey Unknown**, **neutral Inactive**.

## Scenarios

| Scenario | Source / transport | Steps | Direct failure | Dependants | Records shown | Recovery | Evidence reference |
|---|---|---|---|---|---|---|---|
| Normal processing | Wikimedia RecentChanges / SSE | 7 | none | none; stages turn green in order | weekly recent-change records from the 420 s capture | none needed; the baseline | `evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl` |
| Source connection failure | USGS earthquakes / HTTP polling | 8 | Collect fails at step 4 and stays failed through step 5 | Store, Clean, Analyse, Deliver turn amber; no dependant ever fails | recorded USGS events before and after the outage | retry with backoff, keep offsets, drain the backlog, verify caught-up counts | `evidence/captures/usgs_geojson_2026-12-06T043942Z.jsonl` |
| Invalid and duplicate records | CSV batch / file upload | 6 | Clean degrades while it rejects rows | Analyse and Deliver wait, then recover | 54 recorded CSV rows plus 9 fabricated bad/duplicate rows | fix the producer, re-ingest only corrected rows, keep quarantine visible | `evidence/captures/usgs_csv_2026-12-06T040601Z.jsonl` |
| Processing backlog | Wikimedia RecentChanges / SSE | 8 | none; Store→Deliver queue up | Store, Clean, Analyse, Deliver degrade while Collect stays green | recorded recent-change bursts | pause the source or add capacity, drain in order, resume when Deliver is current | `evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl` |

Quarantine reason codes exercised: `E_SCHEMA_MISSING_TIME`, `E_SCHEMA_MISSING_ID`,
`E_SCHEMA_BAD_TIME`, `E_SCHEMA_MISSING_MAGNITUDE`, `E_VALUE_NOT_NUMERIC`, `E_VALUE_OUT_OF_RANGE`,
`E_DUPLICATE_EVENT_ID`.

## What a visitor can do

1. Choose one of four scenarios.
2. Play, pause, resume, reset, step forward, and change speed (0.5×, 1×, 2×) with mouse or keyboard.
3. Watch five stage cards report purpose, technology, current semantic state, simulated counts,
   available evidence and dependency impact.
4. Read, for every step, what happened, why, which stage is affected, what still works, what happens
   to new versus existing records, the appropriate recovery, and the evidence behind it.
5. Inspect the arriving records, each labelled RECORDED (with provenance) or SYNTHETIC.

Motion runs only while playback advances; under `prefers-reduced-motion: reduce` no flow animation
plays and the counts still update.
