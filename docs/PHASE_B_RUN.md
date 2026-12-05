# Phase B experimental slice

Run from this checkout with Python 3.12 and the pinned requirements installed in a virtualenv
outside the repository. Start the Phase A Kafka broker using `docker compose up -d kafka`.
The source, consumer, and API are separate processes:

```sh
export PYTHONPATH=src
export LIVELENS_USER_AGENT='LiveLensBot/0.1 (https://github.com/GeeteshSingh)'
python -m livelens consumer --db /absolute/path/to/livelens.sqlite3
python -m livelens source --limit 3
LIVELENS_DB=/absolute/path/to/livelens.sqlite3 python -m uvicorn livelens.api:app --host 127.0.0.1
```

Run those last three commands in separate terminals; the consumer runs continuously. Verify
`GET /health` and `GET /metrics/windows` at `127.0.0.1:8000`. Health covers the SQLite projection
only, not broker or upstream connectivity. Source waits for each Kafka acknowledgement before
reading the next frame. The consumer commits a broker offset after the SQLite transaction
persists either an accepted observation and minute count or bounded quarantine metadata.

The source persists the SSE cursor to `livelens-source.sqlite3` only after a broker acknowledgement,
resumes with `Last-Event-ID` after restart and retries disconnects, timeouts, 429 and 5xx with
bounded exponential backoff and jitter. Set `--source-db` to a durable per-source path; use a
single source process per endpoint/topic/state database. A broker acknowledgement followed by
checkpoint failure can produce a duplicate after restart. Replay depends on Wikimedia accepting
and retaining the cursor; the upstream replay window, complete datacenter coverage, and absence
of gaps have not been proved. A malformed/oversized frame increments a durable rejection counter
and stops at the last acknowledged cursor, requiring operator action; no raw pre-Bronze payload
is retained. Producer errors stop the process. Quarantine before Bronze, classifier integration,
state retention, and process-kill recovery have not been established. State is capped at 100,000 events and 100,000 quarantine entries;
reaching either cap stops consumption without committing that offset. SQLite is single-consumer
only. Never claim lossless, at-least-once end-to-end, or effectively-once based on the smoke test.
Raw Bronze retention is configured as a 24-hour eligibility window, not a deletion deadline.

Duplicate event IDs are compared using entity ID, event time, and a canonical payload digest
excluding only Wikimedia `meta.offset`, `meta.partition`, and `meta.topic`; other changes
are quarantined as identity conflicts. Existing databases created before this digest was added
cannot prove semantic equality for old rows: a redelivery of such a row is quarantined, not
silently discarded. Rebuild the projection from retained Bronze if this is unacceptable.

Reproduce the local broker integration suite with `LIVELENS_TEST_KAFKA=1 python -m unittest
discover -s tests`; it creates a uniquely named test topic with a one-hour retention setting.
The live smoke script creates a uniquely named Bronze topic with a 24-hour retention setting,
then stores three real events and prints counts only. Topics are not deleted automatically.
