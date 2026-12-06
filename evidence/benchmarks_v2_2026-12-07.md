# AC-V2-08 the four benchmarks

Date: 2026-12-07 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, NVMe, Linux x86_64 (host `opstree-Latitude-3410`).
Runtimes: Python 3.12.3, OpenJDK 21.0.13.1, Node/Vite 7.3.8 (frontend), Apache Kafka 4.4.0,
fastapi 0.165.2 / starlette 1.6.0.

Reproduce:

```
python scripts/bench_v2.py --ingest-events 20000 --process-events 5000 --api-requests 60
```

Raw output (all four sections):

```json
{
  "ingestion": {
    "events": 20000, "payload_bytes": 20346678, "duration_seconds": 0.57,
    "throughput_events_per_second": 35109.9, "throughput_mib_per_second": 34.06,
    "latency_p50_ms": 522.85, "latency_p95_ms": 533.087, "latency_p99_ms": 533.243,
    "dropped_events": 0, "errors": 0, "cpu_percent": 24.1, "peak_rss_kb": 91796
  },
  "processing": {
    "events": 5000, "accepted": 5000, "duration_seconds": 116.45,
    "throughput_events_per_second": 42.9,
    "latency_p50_ms": 21.899, "latency_p95_ms": 30.145, "latency_p99_ms": 34.202,
    "dropped_events": 0, "errors": 0, "cpu_percent": 7.7, "peak_rss_kb": 96820
  },
  "api": {
    "endpoint": "/classification", "dataset_rows": 100000, "requests": 60, "warmup": 5,
    "duration_seconds": 0.26, "throughput_requests_per_second": 233.5,
    "latency_p50_ms": 3.876, "latency_p95_ms": 4.034, "latency_p99_ms": 4.098,
    "dropped_events": 0, "status_ok": 65, "status_other": 0, "peak_rss_kb": 56228
  },
  "frontend": {
    "build_seconds": 5.63, "assets": 3, "total_bytes": 282523, "total_gzip_bytes": 83391,
    "initial_js_gzip_bytes": 78175,
    "largest_assets": [
      {"file": "assets/index-Byy3JnqX.js", "bytes": 256965, "gzip_bytes": 78175},
      {"file": "assets/index-CXGVtD6Y.css", "bytes": 25202, "gzip_bytes": 4956},
      {"file": "index.html", "bytes": 356, "gzip_bytes": 260}
    ],
    "dropped_events": 0, "errors": 0
  }
}
```

Per-benchmark notes and template fields:

- **Ingestion.** Dataset: 20,000 synthetic but contract-valid Bronze envelopes (20,346,678 bytes) on
  a fresh topic. Workload: idempotent producer, `acks=all`, one partition. Duration 0.57 s.
  Throughput 35,109.9 events/s (34.06 MiB/s). Per-message delivery latency p50/p95/p99
  522.85/533.09/533.24 ms — this includes the producer's batching window before delivery. CPU 24.1%,
  peak RSS 91,796 KiB, dropped 0.
- **Processing.** Dataset: 5,000 of the same envelopes. Workload: the real Python consumer loop with
  SQLite `synchronous=FULL`, event-time Gold fold, synchronous offset commit. Duration 116.45 s,
  42.9 events/s, per-event consume+apply latency p50/p95/p99 21.90/30.15/34.20 ms. CPU 7.7%, peak RSS
  96,820 KiB, dropped 0. The low throughput is the durability cost of one full fsync transaction per
  event, measured rather than estimated.
- **API.** Dataset: a synthetic 100,000-row projection. Workload: single client, 5 warm-up + 60
  requests to `/classification` over real HTTP (uvicorn). 233.5 requests/s; p50/p95/p99
  3.876/4.034/4.098 ms; server RSS 56,228 KiB; 65 OK, 0 failures.
- **Frontend.** Workload: production `vite build` of the V1 dashboard. Build 5.63 s; 3 assets;
  total 282,523 bytes raw / 83,391 bytes gzip; initial JS 78,175 bytes gzip; 0 errors.
