# Delivery semantics

This page states precisely what each LiveLens runtime guarantees, and what it does not. It applies to
the V2 local Spark profile beside the V1 Python consumer. Evidence: `docs/EVIDENCE.md` (V2 rows).

## Vocabulary

- **At-most-once** — a message may be lost, never duplicated.
- **At-least-once** — a message is never lost, may be duplicated.
- **Exactly-once effect** — a downstream state change happens once per distinct `event_id`, even
  under retry, restart or redelivery. It is a property of the *sink transaction*, not of Kafka.

## Bronze (Kafka `livelens.bronze.raw.v1`)

- Producers use `acks=all` and `enable.idempotence=True` (`src/livelens/pipeline.py`), so a broker
  retry of the same producer session does not duplicate a record. This is producer idempotence, not
  end-to-end exactly-once.
- An adapter acknowledges a source cursor only after the broker accepted the record. A crash between
  produce and acknowledge can re-produce the same observation, so Bronze is **at-least-once**.
  Duplicates are harmless because `event_id` is deterministic from source-stable fields
  (`docs/contracts/bronze_envelope.md`).
- Bronze retention is broker-side `retention.ms` (24 h in V1). No replay beyond retention.

## Python consumer → Silver/Gold (reference runtime)

- **Exactly-once effect in Silver** per `event_id`: `Silver.apply` inserts the event and increments
  its minute count in one SQLite transaction with `synchronous=FULL`; the broker offset is committed
  only after that transaction returns. A redelivered event returns `False` and changes nothing.
- Not guaranteed: ordering across partitions, multi-writer access (SQLite is single-writer), or
  exactly-once across the Silver→API chain (the API is read-only).
- Capacity is bounded by `max_events`; reaching it stops the consumer and leaves the offset
  uncommitted (no silent drop).

## Spark local profile (`scripts/spark_stream.py`)

Guaranteed, in the measured single-node configuration:

- **Exactly-once effect for the Parquet sinks** across `kill -9` and restart. Verified for Gold
  (AC-V2-02) and Silver zero-duplicate (AC-V2-04). Mechanism: Spark's checkpoint commits Kafka
  offsets; a driver-side committed-batch ledger plus a seen-set of `event_id`s in
  `--checkpoint/state/state.sqlite3` makes a re-run batch either skipped or its batch directory
  deleted and rewritten. Event-time windows are folded by `(source_id, minute)` at compaction, so the
  result is order-independent.
- **Event-time routing**: events with `event_time >= max_seen − allowed_lateness` are accepted; older
  events go to the `late/` sink, never silently dropped. Reconciliation `in = on_time + late +
  quarantined` holds (AC-V2-01).
- **Duplicates**: a redelivered `event_id` is not written to Silver twice, including across a
  restart (AC-V2-04).
- **Equivalence**: same Bronze input yields Gold equal to the Python runtime, tolerance 0 rows on the
  measured fixture (AC-V2-10).

**Not guaranteed** by the Spark profile:

- Exactly-once if the checkpoint directory is deleted or corrupted; the job then restarts from
  `--starting-offsets` and may duplicate rows in the file sinks.
- Exactly-once across multiple concurrent writers to the same `--out`/`--checkpoint`, or across
  machines. It is a single-driver profile.
- Any guarantee at production scale: the dedup seen-set is driver memory plus SQLite; that is sized
  for the measured ~10^4–10^5 events, not unbounded state.
- Transactions with an external database or the Gold serving API — the Spark job writes files only.
- Ordering of output rows, or schema evolution (breaking changes are not handled in this slab;
  AC-V2-03 is later work).
- Retention or deletion of Spark output; nothing in this profile trims old `batch_id` directories.

## Late and quarantine sinks

Records beyond the watermark (`late/`) and invalid envelopes (`quarantine/`) are retained with a
`reason_code` and the Kafka partition/offset for inspection. They are excluded from Silver and Gold
and are counted in the reconciliation. They are **not** replayed automatically; a replay is an
operator action.
