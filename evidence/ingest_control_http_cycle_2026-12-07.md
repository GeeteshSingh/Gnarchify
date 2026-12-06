# Ingestion control plane — full lifecycle by HTTP only

Date: 2026-12-07 (Asia/Calcutta). Hardware: Linux 6.8.0-151-generic x86_64, host opstree-Latitude-3410.
Python: Python 3.12.3.
Broker: apache/kafka 4.4.0 (docker, compose project livelens-ctrl) on 127.0.0.1:9292.
API: uvicorn livelens.api:app on 127.0.0.1:8099, env LIVELENS_DATA_MODE=live, LIVELENS_KAFKA_BOOTSTRAP=127.0.0.1:9292.

This transcript proves, by HTTP alone, the cycle the brief requires: add source → validate →
preview → start → records increase → pause (frozen) → resume (increase) → disconnect → remove
configuration with data retained. The only out-of-band commands are starting the broker and the
API process; every operation below is a curl call. Kafka offset verification is appended at the end.

```

$ curl -s http://127.0.0.1:8099/sources
{"schema":"livelens.ingest-control/1","sources":[]}

$ curl -s -X POST http://127.0.0.1:8099/sources -d '{kind:wikimedia...}'
{"id":"9e082b311d2344878178d93fbb85a309","source":{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"inactive","last_error":null,"records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}}
SOURCE_ID=9e082b311d2344878178d93fbb85a309

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/validate
{"ok":true,"detail":"event stream reachable; first frame parsed","checked_at":"2026-12-06T19:57:45.841Z"}

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/preview
{"ok":true,"records":[{"event_time":"2026-12-06T19:57:46.637Z","entity_id_digest":"sha256:80e22dbd5fc1ac70adba08c462acbfd115f6d9b0c6a446799e0a1471c86d0bf0","bytes":946},{"event_time":"2026-12-06T19:57:46.639Z","entity_id_digest":"sha256:739bf6d64e404bff959170751f7cefea96afa19fa6c8a2ee4b1c406be5336071","bytes":1435},{"event_time":"2026-12-06T19:57:46.656Z","entity_id_digest":"sha256:33a4adbfbe460d9993f7bd07d86140b10a5feaec880871d5e4e1f73e290f7934","bytes":1324},{"event_time":"2026-12-06T19:57:46.677Z","entity_id_digest":"sha256:a0d60d86c50b64f280f5fbe12c5556bfd11eb5bc43ce2f689fcb13255d9122f2","bytes":1411},{"event_time":"2026-12-06T19:57:46.698Z","entity_id_digest":"sha256:7bad3f7d7d0d988918259bead05c6f407a8a4ef3164dce2a08976efb38ad9d00","bytes":1420}],"count":5,"truncated":true,"detail":"live stream sample","schema":"livelens.ingest-control/1"}

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/start
{"source":{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"connecting","last_error":null,"records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}}
poll 1: connecting 0
poll 2: connecting 0
poll 3: running 21

$ curl -s http://127.0.0.1:8099/sources  # after start
{"schema":"livelens.ingest-control/1","sources":[{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"running","last_error":null,"records_ingested":21,"last_event_at":"2026-12-06T19:57:49.511Z","created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}]}

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/pause
{"source":{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"paused","last_error":null,"records_ingested":26,"last_event_at":"2026-12-06T19:57:49.584Z","created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}}

$ curl -s http://127.0.0.1:8099/sources  # after pause (records frozen)
{"schema":"livelens.ingest-control/1","sources":[{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"paused","last_error":null,"records_ingested":26,"last_event_at":"2026-12-06T19:57:49.584Z","created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}]}

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/resume
{"source":{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"connecting","last_error":null,"records_ingested":26,"last_event_at":"2026-12-06T19:57:49.584Z","created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}}
resume-poll 1: before=26 now=26
resume-poll 2: before=26 now=26
resume-poll 3: before=26 now=47

$ curl -s -X POST http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309/disconnect
{"source":{"id":"9e082b311d2344878178d93fbb85a309","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"inactive","last_error":null,"records_ingested":63,"last_event_at":"2026-12-06T19:57:53.866Z","created_at":"2026-12-06T19:57:44.631Z","updated_at":"2026-12-06T19:57:44.631Z"}}

$ curl -s -X DELETE http://127.0.0.1:8099/sources/9e082b311d2344878178d93fbb85a309
{"removed":true,"id":"9e082b311d2344878178d93fbb85a309","purged":false,"data_retained":true}

$ curl -s http://127.0.0.1:8099/sources  # configuration removed, data retained
{"schema":"livelens.ingest-control/1","sources":[]}


# Kafka confirmation that the ingested records really landed on the Bronze topic
$ python -c "AdminClient.list_offsets(livelens.bronze.raw.v1)"
partitions 3 offsets {0: 23, 1: 27, 2: 15} total_messages 65
```

Note: records_ingested at disconnect was 63; the topic held 65 messages from this and one earlier
probe run in the same evidence session. Each record is published with acks=all + idempotence and
counted only after broker acknowledgement (pipeline.send), so an increment is proof of delivery.
