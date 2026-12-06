# Data sources

Three real sources, one per transport shape, chosen so V1 exercises SSE push, scheduled HTTP pull and a bounded file
without a key, a payment or an account. Everything here was verified by request from this machine on 2026-12-06 and
the raw status codes, headers, timings and payload samples are in `evidence/data_sources_2026-12-06.md`.

| # | Source | `source_id` | Transport | Cadence | Format | Licence | Personal data |
|---|---|---|---|---|---|---|---|
| A | Wikimedia RecentChanges | `wikimedia.recentchange` | SSE (push, one long HTTP response) | continuous, ~40 events/s measured | JSON per event, schema `/mediawiki/recentchange/1.0.x` | CC BY-SA 4.0 / GFDL for text contributions; facts are attributed to Wikimedia | yes (`user`, `comment`, `parsedcomment`) |
| B | USGS earthquakes, summary feed | `usgs.earthquake.summary` | HTTP poll | document cached 60 s; poll at 60 s | GeoJSON `FeatureCollection` | U.S. Public Domain | no |
| C | USGS earthquakes, spreadsheet feed (and user CSV upload) | `upload.csv` | bounded file | whole document replaced on update | CSV (RFC 4180) | U.S. Public Domain | depends on the uploaded file; uploads are the user's own data |

## A. Wikimedia RecentChanges over EventStreams

- Endpoint: `https://stream.wikimedia.org/v2/stream/recentchange`. HTTP/2 200, `content-type: text/event-stream;
  charset=utf-8`, `cache-control: no-cache`. Time to first byte measured 1.17 s; the connection is meant to stay open.
- Payload: one JSON object per `data:` frame. `$schema` in the payload is `/mediawiki/recentchange/1.0.0` while the
  published schema is `mediawiki/recentchange/1.0.1`; the schema allows additional properties and requires only
  `$schema` and `meta`, so the adapter parses defensively and validates the fields it uses.
- Fields used: `meta.dt` (event time), `meta.domain`, `meta.id`, `meta.topic`, `meta.partition`, `meta.offset`,
  `meta.stream`, `id` (rc_id), `wiki`, `type`, `namespace`, `title`, `user`, `bot`, `timestamp`, `comment`,
  `revision`, `length`.
- Identity: `sha256("wikimedia.recentchange|<meta.domain>|<id>")`; fallback to `meta.id` when `id` is absent (4 of 489
  events in the capture had no `id`). See `docs/contracts/bronze_envelope.md` §2.
- Resume: the stream emits an SSE `id:` per event containing a JSON array of per-datacentre Kafka positions
  (`eqiad` and `codfw`); the client echoes it as `Last-Event-ID`. A `since=` query parameter also exists. A cursor is
  therefore a *set* of positions, and the adapter deduplicates on `event_id` rather than trusting the position.
- Canary events: the service injects test events with `meta.domain == "canary"`; the adapter drops them and counts them
  (`dropped_canary_total`), never silently.
- Rate and etiquette: "small scale external tool developers" per Wikimedia's own documentation; no hard read rate
  limit is published, but requests must be serial and back off with jitter on 5xx/timeouts. Live traffic measured at
  1,828 events in 45.1 s (40.6 events/s, 62 KB/s, p95 inter-arrival 95 ms).
- User-Agent: mandatory in practice. `LiveLens/<version> (+<project URL>; <contact email>)`; generic agents such as
  `curl` or `Python-urllib` may be refused with 403. The contact value must be real before any public deployment.
- Attribution: Wikimedia content is CC BY-SA 4.0 / GFDL. Every screen that shows Wikimedia titles or comments must
  carry "Source: Wikimedia projects, CC BY-SA 4.0" and link to the source project; exports include the same line.
  We do not relicense or claim ownership of the payload.
- Personal data: `user` is the editor's username — and, per MediaWiki's documentation, the IP address of an
  unregistered editor (since the 2024 temporary-account rollout anonymous edits normally carry a temporary account
  name instead, but the field must be treated as IP-capable). `comment` and `parsedcomment` are free text written by a
  person. `title` can be a person's name.
  Retention-minimisation rule applied: these fields never leave Bronze (no Silver/Gold projection, no log line, no
  export), and no copy is written outside the Bronze topic. The topic is configured with a 24-hour retention window,
  hourly segment rolls and a 60-second deletion check, which gives an expected lifetime of about a day — not a
  guaranteed deadline, because Kafka deletes whole segments on a periodic check and a stopped broker deletes nothing
  (`evidence/retention_mechanism_2026-12-06.md`). We claim no anonymisation and no erasure deadline. This sits well
  inside Wikimedia's own 90-day guideline for non-public data. See contract §4 and §7.

## B. USGS earthquake summary (HTTP poll, GeoJSON)

- Endpoint used: `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson` (the same family covers
  `all_day`, `all_week`, `2.5_day`, magnitude thresholds and `significant_*`).
- Response: HTTP/2 200, `content-type: application/json`, `cache-control: public, max-age=60`, `last-modified`,
  CloudFront-served. Measured 5,995 bytes, 8 features, TTFB 0.56 s.
- Cadence: the feed document itself is cached for 60 s (Wikipedia/USGS FAQ: "GeoJSON 7-days and less feeds are cached
  for 1 minute"), so polling faster than 60 s is wasted work. Event latency after an earthquake is ~2.5 min (California)
  to ~20 min (worldwide), which is a property of the source, not of the pipeline.
- Payload: `metadata.generated`, `metadata.count`, `features[].id` (`net`+`code`), `properties.{mag,place,time,updated,
  status,tsunami,sig,net,type,url}`, `geometry.coordinates` `[lon, lat, depth_km]`. `time` and `updated` are epoch ms.
- Identity (two levels): `entity_id = sha256("usgs.earthquake|<feature.id>")` is the earthquake;
  `event_id = sha256("usgs.earthquake.summary|<feature.id>|<properties.updated>|<observation_digest>")`,
  where the digest hashes canonical JSON of properties and geometry as specified in the Bronze contract.
  USGS defines `updated` as the most recent update time in epoch milliseconds; changed content at the same timestamp
  also gets a different event ID. Silver chooses greatest `updated`, with equal timestamps broken deterministically
  by lexicographically greatest event ID; this tie-break does not establish which observation is newer.
- Paging: none. The document is a snapshot; an event that leaves the window disappears from the next poll, which is
  why Bronze is the durable record.
- Licence: U.S. Public Domain; USGS asks for credit ("Credit: U.S. Geological Survey, Department of the Interior/USGS").
- Personal data: none.
- Note: the "Feed Lifecycle Policy" link on USGS's own feed index returned HTTP 404 on 2026-12-06. No published
  per-second rate limit was found; the product's 60 s poll matches the cache header and is not abusive. If the feed
  ever changes shape, the adapter must quarantine (`Q_SOURCE_SCHEMA_UNKNOWN`) rather than guess.

## C. Bounded CSV path

Two uses, one contract:

1. `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.csv` — the same USGS window as B in spreadsheet
   form. 22 columns, 1.8 KB for 8 rows, RFC 4180 quoting (`place` contains commas), UTF-8. It is a bounded, complete
   document: reading it end to end is the end of the input, which is what makes `BATCH` classification meaningful.
2. A user-uploaded CSV through the product's upload path (V1-08). Treated as untrusted input: size cap, row cap,
   content-type and magic-byte check, encoding check, schema check, quarantine on failure.

- CSV columns (USGS): `time,latitude,longitude,depth,mag,magType,nst,gap,dmin,rms,net,id,updated,place,type,
  horizontalError,depthError,magError,magNst,status,locationSource,magSource`.
- Identity: `sha256("upload.csv|<file_sha256>|<row_number>")`, where `row_number` counts data rows after the header
  starting at 1. Re-reading the same file yields the same ids; editing the file yields a new file hash and therefore new
  ids, which is correct.
- Event time: the `time` column (`event_time_basis: source_declared`); a file with no time column is admitted with
  `event_time_basis: file_mtime` and excluded from event-time windows.
- Safety: `place` and every text field are untrusted. Rendered with escaping; exported with formula-injection
  protection (a leading `=`, `+`, `-`, `@` is prefixed with `'`). CSV parsing is bounded to the declared row cap.

## Transport is not workload

All three feed the same Bronze envelope. Transport (`SSE`, `HTTP_POLL`, `FILE_STATIC`) is recorded as a hint and is
never used to decide how work is delivered: the USGS poll delivers a batch of events each with its own timestamp, so the
workload classifier sees the arrival pattern downstream. This is the control/data-plane split of the master spec §3.1;
the detector never opens, closes or reconfigures these connections.

## Attribution summary for the UI and exports

| Source | Line to show |
|---|---|
| Wikimedia | "Source: Wikimedia projects — text licensed CC BY-SA 4.0" + link to the project (e.g. `en.wikipedia.org`) |
| USGS | "Credit: U.S. Geological Survey, Department of the Interior/USGS" |

## Open items (not blockable, recorded)

- Wikimedia's User-Agent requires a real contact address; the placeholder in the capture scripts is not shippable.
- The USGS feed lifecycle policy page is 404; if USGS republishes it, re-check for any change to this document.
- Neither provider publishes a hard rate limit for these endpoints; the product's own budget (60 s poll, serial SSE,
  backoff with jitter, 1 MiB payload cap) is the defensive default.
