# ADR-003: Local durable projection for the Phase B slice

Status: proposed, partial implementation. Date: 2026-12-06.

V1 requires a durable idempotent Silver projection and window counts without a paid service.
Python's standard-library SQLite is used for a single-process local projection: one transaction
inserts the event identity and increments its minute count, with `synchronous=FULL`. Raw payload,
editor identifiers, titles, and comments are not persisted. The producer must commit broker
offsets only after this transaction succeeds; that wiring is not implemented yet.

This is not V2's physical storage decision, an end-to-end delivery guarantee, a multi-writer
design, a retention solution, or a recovery proof. Operational limits, quarantine, state retention,
Kafka consumer integration, and failure-injection tests are still required before a live deployment.
