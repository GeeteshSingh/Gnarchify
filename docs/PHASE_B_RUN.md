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

The source currently stops on disconnect, malformed/oversized frames, or producer failure.
It does not reconnect or durably checkpoint SSE cursors. Reconnect gaps, broker retention,
quarantine before Bronze, classifier integration, state retention, and process-crash recovery
have not been established. State is capped at 100,000 events and 100,000 quarantine entries;
reaching either cap stops consumption without committing that offset. SQLite is single-consumer
only. Never claim lossless, at-least-once end-to-end, or effectively-once based on the smoke test.
Raw Bronze retention is configured as a 24-hour eligibility window, not a deletion deadline.

Reproduce the local broker integration suite with `LIVELENS_TEST_KAFKA=1 python -m unittest
discover -s tests`; it creates a uniquely named test topic with a one-hour retention setting.
The live smoke script creates a uniquely named Bronze topic with a 24-hour retention setting,
then stores three real events and prints counts only. Topics are not deleted automatically.
