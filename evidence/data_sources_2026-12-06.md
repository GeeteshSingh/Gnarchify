# Data source verification evidence — 2026-12-06

> **Correction (2026-12-06, V1-09).** The placeholder contact in §A previously
> embedded a personal handle. It is replaced here with a generic placeholder.
> No HTTP status, header, timing, payload or measurement in this file changed;
> the redaction is recorded because an evidence file was edited.

Host: opstree-Latitude-3410 (Ubuntu 24.04.5, 8 vCPU). Network egress verified in
`evidence/capability_audit_2026-12-06.md`. All commands below were run between 20:04 and 20:22 UTC on 2026-12-05
(local date 2026-12-06, Asia/Calcutta). User-Agent sent for every Wikimedia request:
`LiveLens/0.1 (research; contact: contact@example.invalid)`; the product value will be a real contact before any
public run.

## A. Wikimedia EventStreams `recentchange` (SSE)

### A.1 Endpoint, status, headers, timing

```
$ curl -sS -D sse_headers.txt -A 'LiveLens/0.1 (research; contact: ...)' --max-time 12 \
    -o sse_events.txt 'https://stream.wikimedia.org/v2/stream/recentchange'
HTTP/2 200
access-control-allow-origin: *
access-control-allow-headers: accept, x-requested-with, content-type
access-control-expose-headers: etag
x-content-type-options: nosniff
content-type: text/event-stream; charset=utf-8
cache-control: no-cache
date: Sat, 05 Dec 2026 20:05:05 GMT
server: production-tls
vary: X-Experiment-Enrollments
age: 1
x-cache-int: cp5020 miss
x-request-id: fb356e27-922e-44cb-9942-b2151dbe6501
x-cache: cp5020 int
x-cache-status: int-tls
```

Timing measured separately with `curl -w '%{http_code} ttfb=%{time_starttransfer} total=%{time_total} bytes=%{size_download}'`:

```
http_code=200 ttfb=1.168483s total=30.000259s bytes=1732900   (stream kept open until --max-time; exit 28 expected)
```

Headers the adapter relies on: `content-type: text/event-stream; charset=utf-8` (protocol check),
`cache-control: no-cache` (never cache a live stream), `access-control-allow-origin: *` (browser clients allowed).
`x-request-id` is useful in a bug report but is not stored per event (the payload carries its own `meta.request_id`).

### A.2 Sustained rate and inter-arrival gaps (45 s window)

```
status 200 content-type text/event-stream; charset=utf-8
events 1828 canary 0 seconds 45.1 events/s 40.57 bytes 2819989
inter-arrival ms p50 0.1 p95 94.6
```

40.6 events/s ≈ 62 KB/s (2.8 MB per 45 s). Event inter-arrival is bursty (p50 0.1 ms, p95 94.6 ms), which is why the
workload detector is fed arrival timestamps and why the adapter must not assume an even tick.

### A.3 Payload schema (as received)

`$schema` value observed in every event: `/mediawiki/recentchange/1.0.0`. The published schema is
`mediawiki/recentchange/1.0.1` (`https://schema.wikimedia.org/repositories/primary/jsonschema/mediawiki/recentchange/latest.yaml`,
fetched 2026-12-06): `additionalProperties: true`, required `$schema` and `meta`; `meta` requires `dt`, `stream`.

Top-level keys observed over 489 events, with counts (a key being absent is normal, e.g. `revision` only on
`edit`/`new`; `log_*` only on `log`):

```
$schema 489, meta 489, id 485, type 489, namespace 489, title 489, title_url 489, comment 489,
timestamp 489, user 489, bot 489, notify_url 471, minor 239, patrolled 159, length 239, revision 239,
server_url 489, server_name 489, server_script_path 489, wiki 489, parsedcomment 489,
log_id 18, log_type 18, log_action 18, log_params 18, log_action_comment 18
meta keys: domain, dt, id, offset, partition, request_id, stream, topic, uri
```

Event types in that window: `categorize` 232, `edit` 219, `new` 20, `log` 18; 27 wikis, 28 domains. `userid` was **not**
present in any of the 489 events (so identity must not depend on it). `id` (rc_id) was absent on 4 events, which is why
the contract defines an `meta.id` fallback.

One full `edit` event (truncated at the end for brevity):

```json
{"$schema":"/mediawiki/recentchange/1.0.0",
 "meta":{"uri":"https://commons.wikimedia.org/wiki/File:...","request_id":"2d6ed97d-c130-4ff9-86cc-0b1c057247de",
         "id":"b8ac9eea-a6ee-45cf-b9c4-212050c2ebe1","domain":"commons.wikimedia.org",
         "stream":"mediawiki.recentchange","dt":"2026-12-05T20:05:05.092Z",
         "topic":"codfw.mediawiki.recentchange","partition":0,"offset":2217619113},
 "id":3553912436,"type":"edit","namespace":6,"title":"File:Georgia, Abkhasia, ... .jpg",
 "comment":"Removing from [[Category:Abandoned buildings in Georgia (country)]]",
 "timestamp":1796501104,"user":"YeraC","bot":false,"minor":false,"patrolled":false,
 "length":{"old":5727,"new":5673},"revision":{"old":1310366228,"new":1310912358},
 "server_url":"https://commons.wikimedia.org","server_name":"commons.wikimedia.org",
 "server_script_path":"/w","wiki":"commonswiki","parsedcomment":"Removing from <a href=...>"}
```

Note `meta.dt` (stream event time) and `timestamp` (revision Unix time) are different clocks in the same payload;
`meta.topic` shows the datacenter (`codfw` here), and `meta.partition`/`meta.offset` are the upstream Kafka position.

### A.4 Terms, licence, user agent

| Item | Statement (verbatim or tightly paraphrased) | URL (fetched 2026-12-06) |
|---|---|---|
| Service purpose | "The public EventStreams service is intended for use by small scale external tool developers." Not for WMF production services. | https://wikitech.wikimedia.org/wiki/Event_Platform/EventStreams |
| Canary events | The documented example code discards events where `data.meta.domain === 'canary'`. | same |
| User-Agent | "Scripts should use an informative User-Agent string with contact information, or they may be blocked without notice." Generic agents such as `curl`, `Python-urllib` are discouraged; requests without a descriptive UA may fail with HTTP 403. | https://foundation.wikimedia.org/wiki/Policy:User-Agent_policy |
| Request rate | "There is no hard speed limit on read requests, but be considerate"; make requests in series; exponential backoff with `maxlag` where applicable. | https://www.mediawiki.org/wiki/API:Etiquette |
| Content licence | Contributions are licensed "Creative Commons Attribution-ShareAlike 4.0 International License (CC BY-SA 4.0)" and GFDL; reusers may comply with either. | https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use (section 7) |
| Personal-data retention (WMF's own) | IP addresses and similar non-public personal data are deleted, aggregated or de-identified after at most 90 days. | https://foundation.wikimedia.org/wiki/Policy:Data_retention_guidelines |
| IP in the feed | `rc_user_text` "holds the text of the username ... or the IP address if the change was made by an unregistered user"; `rc_ip` also exists in the DB when `$wgPutIPinRC` is enabled. The stream schema has no `ip` property. | https://www.mediawiki.org/wiki/Manual:Recentchanges_table ; schema YAML above |

Consequence applied in the contract: `user`, `comment`, `parsedcomment` are treated as personal data; they never enter
Silver/Gold projections and raw Bronze retention for this source is capped at 24 h in Kafka / 7 days for any copy.

### A.5 What the public stream does not guarantee

No published SLA. Resumption is available two ways: the stream emits one SSE `id:` field per event (489 of 489 events
in the capture; `event: message`, no `retry:`), which clients echo back as `Last-Event-ID`, or a `since=` query
parameter. The captured ids are positions, not event ids:

```
id: [{"topic":"eqiad.mediawiki.recentchange","partition":0,"offset":-1},{"topic":"codfw.mediawiki.recentchange","partition":0,"timestamp":1796501105093}]
```

That is a per-datacenter Kafka position (here `eqiad` is idle at offset -1 and `codfw` is the live one), so a cursor is
a set of positions, not a scalar. The same `rc_id` can therefore appear on more than one datacenter topic, and the
adapter deduplicates on the deterministic `event_id`, not on stream position.

## B. USGS earthquake summary feeds (HTTP poll, GeoJSON)

### B.1 Status, headers, timing

```
$ curl -sS -D hdr.txt -A 'LiveLens/0.1 (research)' \
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson'
code=200 ttfb=0.555828s total=0.555998s bytes=5995
HTTP/2 200
content-type: application/json; charset=utf-8
content-length: 5995
date: Sat, 05 Dec 2026 20:04:58 GMT
cache-control: public, max-age=60
expires: Sat, 05 Dec 2026 20:05:58 GMT
last-modified: Sat, 05 Dec 2026 20:04:58 GMT
x-cache: Hit from cloudfront
age: 25
access-control-allow-origin: *
strict-transport-security: max-age=31536000
```

Headers the adapter relies on: `cache-control: public, max-age=60` (polling faster than once per minute re-reads the
same cached document), `last-modified` (conditional `If-Modified-Since` re-fetch), `access-control-allow-origin: *`.

### B.2 Payload

```json
{"type":"FeatureCollection",
 "metadata":{"generated":1796501098000,"url":"...","title":"USGS All Earthquakes, Past Hour","status":200,"api":"2.8.2","count":8},
 "features":[{"type":"Feature",
   "properties":{"mag":1.85,"place":"2 km ESE of The Geysers, CA","time":1796499984630,"updated":1796500079105,
                 "tz":null,"url":"...","detail":"...","felt":null,"cdi":null,"mmi":null,"alert":null,
                 "status":"automatic","tsunami":0,"sig":53,"net":"nc","code":"75474061",
                 "ids":",nc75474061,","sources":",nc,","types":",nearby-cities,origin,phase-data,",
                 "nst":27,"dmin":0.01144,"rms":0.04,"gap":73,"magType":"md","type":"earthquake",
                 "title":"M 1.9 - 2 km ESE of The Geysers, CA"},
   "geometry":{"type":"Point","coordinates":[-122.738166809082,38.7718314512,1.33000004291534]},
   "id":"nc75474061"}],
 "bbox":[...]}
```

8 features in the past-hour window at capture time. `time` and `updated` are epoch milliseconds;
`id` is the event id (`net` + `code`); `ids` may list several network ids for the same event.

### B.3 Terms and cadence

| Item | Statement | URL (fetched 2026-12-06) |
|---|---|---|
| Copyright | "USGS-authored or produced data and information are considered to be in the U.S. Public Domain." Credit requested. | https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits |
| Attribution wording | Credit: U.S. Geological Survey, Department of the Interior/USGS | same |
| Update cadence | "GeoJSON 7-days and less feeds are cached for 1 minute" (observed `max-age=60`). Event processing latency: ~2.5 min California, ~8 min elsewhere in the US, ~20 min worldwide. | https://www.usgs.gov/faqs/how-quickly-earthquake-information-posted-usgs-website-and-sent-out-earthquake-notification |
| Feed lifecycle policy | The page linked from the feed index (`/earthquakes/feed/policy.php`) returns **HTTP 404** today; no replacement found on the feed index. Recorded as an unavailable reference, not as a licence statement. | https://earthquake.usgs.gov/earthquakes/feed/policy.php |
| Rate limit | No published request-per-second limit found on the summary-feed pages or the FDSN event API page. The product polls at 60 s, matching `max-age`, and sends a descriptive User-Agent. | https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php , https://earthquake.usgs.gov/fdsnws/event/1/ |
| Personal data | None. The payload describes seismic events and place names. | — |

## C. Bounded CSV path

```
$ curl -sS -A 'LiveLens/0.1 (research)' -w 'code=%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n' \
    -o usgs_all_hour.csv 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.csv'
code=200 ttfb=1.180664s total=1.180867s bytes=1755
```

Header and first row:

```
time,latitude,longitude,depth,mag,magType,nst,gap,dmin,rms,net,id,updated,place,type,horizontalError,depthError,magError,magNst,status,locationSource,magSource
2026-12-05T19:46:24.630Z,38.771831512451,-122.73816680908,1.3300000429153,1.85,md,27,73,0.01144,0.04,nc,nc75474061,2026-12-05T19:47:59.105Z,"2 km ESE of The Geysers, CA",earthquake,0.23,0.289999992,0.13,30,automatic,nc,nc
```

22 columns, UTF-8, RFC 4180 quoting (the `place` field is quoted because it contains a comma), no pagination: the
document is a whole snapshot replaced on each update. Measured size 1.8 KB for 8 rows. `place` is untrusted text
(earthquake names can contain quotes and commas) and must be escaped on render and CSV-injection-safe on export.

## D. Not verified

- The USGS lifecycle policy text (page 404).
- Any published per-second rate limit for either provider (none found).
- Behaviour of the Wikimedia stream across a 24 h period (peak traffic, maintenance windows): not observed.
- Whether the `since` resumption parameter behaves as documented: not tested (the adapter does not depend on it in V1).
