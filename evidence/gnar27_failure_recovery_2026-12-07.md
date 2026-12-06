# GNAR-27 failure and recovery transcript

API: http://127.0.0.1:8099
Frontend: http://127.0.0.1:5190
Endpoint (bad): https://example.com/not-a-stream
Endpoint (fixed): https://stream.wikimedia.org/v2/stream/recentchange

POST /sources → 201 {"id":"f14740e5e3844faf8f88a155a539db3e","source":{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://example.com/not-a-stream","user_agent_set":true},"state":"inactive","last_error":null,"records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T20:06:14.188Z"}}
POST /sources/f14740e5e3844faf8f88a155a539db3e/start → 200 {"source":{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://example.com/not-a-stream","user_agent_set":true},"state":"connecting","last_error":null,"records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T20:06:14.188Z"}}
GET /sources → 200 {"schema":"livelens.ingest-control/1","sources":[{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://example.com/not-a-stream","user_agent_set":true},"state":"connecting","last_error":null,"records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T20:06:14.188Z"}]}
GET /sources → 200 {"schema":"livelens.ingest-control/1","sources":[{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://example.com/not-a-stream","user_agent_set":true},"state":"failed","last_error":"adapter process exited with status 1","records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T

**Server reports failed:** state=failed last_error="adapter process exited with status 1" updated_at=2026-12-06T20:06:14.188Z

**Workspace failed state:** lag="Not measured" reconnect=true error-shown=true

PATCH /sources/f14740e5e3844faf8f88a155a539db3e → 200 {"source":{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"failed","last_error":"adapter process exited with status 1","records_ingested":0,"last_event_at":null,"created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T20:06:20.766Z"}}
Clicked the workspace Reconnect button (disconnect → start).

**Workspace recovered:** wikimedia · recentchange f14740e5e3844faf8f88a155a539db3e ● Running 61 2026-12-06T20:06:23.754Z Not measured None recorded Reconnect Open in Sources

GET /sources → 200 {"schema":"livelens.ingest-control/1","sources":[{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"running","last_error":null,"records_ingested":61,"last_event_at":"2026-12-06T20:06:23.754Z","created_at":"2026-12-06T20:06:14.188Z","updated_at":"20
**Poll control:** paused-when-hidden=true resumed=true

POST /sources/f14740e5e3844faf8f88a155a539db3e/disconnect → 200 {"source":{"id":"f14740e5e3844faf8f88a155a539db3e","kind":"wikimedia.recentchange","enabled":true,"config_summary":{"endpoint":"https://stream.wikimedia.org/v2/stream/recentchange","user_agent_set":true},"state":"inactive","last_error":null,"records_ingested":95,"last_event_at":"2026-12-06T20:06:24.869Z","created_at":"2026-12-06T20:06:14.188Z","updated_at":"2026-12-06T20:06:20.766Z"}}
DELETE /sources/f14740e5e3844faf8f88a155a539db3e → 200 {"removed":true,"id":"f14740e5e3844faf8f88a155a539db3e","purged":false,"data_retained":true}
