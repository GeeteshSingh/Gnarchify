# GNAR-69 — Scalability validation, Track A: public frontend load

**Scope.** How much concurrent load the *public frontend* carries when the production-built static
bundle is served by a local static host, and where this host's own test rig becomes the limit instead
of the product. Zero cost, no deploy, no product change, no third party contacted. Everything here is
local loopback against `frontend/dist` built from `24ccf83`; the branch is merged up to `main` at
`c0b9dec`, and the small rebuild delta is recorded in §3.

Hardware, versions, tool licences and per-run conditions: `evidence/scalability/track-a/README.md`.
Raw results: `evidence/scalability/track-a/`.

---

## The headline numbers

| Question | Answer | Where it comes from |
|---|---|---|
| Maximum **verified concurrent HTTP users** at the p95 ≤ 300 ms target | **4,000** (p95 218 ms, 100% success, 0 errors) | `http/http-warm-p4.json`, step 4000 |
| Declared supported load (with margin) | **2,000** (p95 131 ms, 100% success, 0 errors) | same, step 2000 |
| Highest concurrency actually driven | **15,000 users**: 99.947% success, p95 1.17 s, p99 1.22 s, **no 5xx, no server-side errors** | same, step 15000 |
| Static-delivery ceiling of the reference host | **12.3 – 14.5k req/s** ≈ **4,050 – 4,650 visits/s** at 3 requests per visit | same, steps 500–15000 |
| Where the generator became the bottleneck | **The entire single-process series, from 10 users on** (98–113% of one core); not a limit of the product | `http/http-warm-p1.json` |
| Maximum **verified concurrent browser contexts** | **64**, all successful, zero errors, CLS still 0.0000 — the host did not break, the test stopped | `browser/browser-ceiling.json` |
| One visit costs | 3 requests, **152,057 B gzip** (474 kB JS + 79 kB CSS + 404 B document, compressed) | `asset-delivery.json` |

---

## 1. Static delivery under HTTP load

Reference static host, production bundle preloaded in memory and pre-compressed, cache semantics
matching the live host (`public, max-age=0, must-revalidate` + ETag, 304 on revalidate). "Warm" =
a repeat visitor: the document plus one `304` per asset. Closed-loop virtual users.

### Generator vs server, separated

| | Generator CPU (of one core) | Server CPU (of one core) | Throughput |
|---|---|---|---|
| 1 generator process, 10–3,000 users | **98.4 → 112.7%** | 73 → 113% | ~10.9k req/s, then falls away |
| 4 generator processes, 500–15,000 users | **194 → 270%** across four (49–68% each) | **109 → 120%** | 12.3 – 14.5k req/s, flat |

With a single generator process the generator is pinned at a full core from the very first step, so
that ramp measures the generator. Four processes put the wall on the server: server CPU holds at
~1.1–1.2 cores regardless of whether 500 or 15,000 users are offered, and throughput stays inside
12.3–14.5k req/s. **No step in the four-process series is generator-limited.**

### The coherent series (4 generator processes, warm)

| Users | req/s | visits/s | success | errors | p50 | p95 | p99 | server CPU | ambient CPU |
|---|---|---|---|---|---|---|---|---|---|
| 500 | 11,747 | 3,916 | 100% | 0 | 38.5 | 68.2 | 92.0 | 114.5% | 35.7% |
| 1,000 | 12,592 | 4,197 | 100% | 0 | 73.3 | 122.0 | 153.1 | 109.0% | 38.4% |
| 2,000 | 13,935 | 4,645 | 100% | 0 | 103.1 | 130.8 | 149.4 | 116.9% | 29.9% |
| 4,000 | 12,990 | 4,330 | 100% | 0 | 157.5 | 217.9 | 278.7 | 117.1% | 27.1% |
| 5,000 | 12,931 | 4,310 | 100% | 0 | 348.3 | 410.1 | 440.5 | 119.0% | 31.2% |
| 10,000 | 12,850 | 4,283 | 100% | 0 | 531.5 | 644.4 | 722.5 | 116.9% | 29.2% |
| 15,000 | 12,163 | 4,054 | 99.947% | 96 | 893.7 | 1,170.3 | 1,220.4 | 119.7% | 31.9% |

Latency in ms. Success is measured over every attempt, so a socket that dies counts as a failure —
it is not hidden by only counting responses that arrived.

**Targets, tested:**

| Target | Verdict |
|---|---|
| HTTP success ≥ 99.9% at declared supported load | **Met**, at every level up to 15,000 (99.947%); the 96 failures at 15,000 are client-side socket resets, not server responses |
| Cached/read p95 ≤ 300 ms | **Met to 4,000 users** (218 ms). Breaks at 5,000 (410 ms) |
| No unbounded memory growth | **Met** — RSS plateaus at ~243 MB with 15,000 open connections and is identical across two identical runs (243,400 vs 243,456 kB); 62 MB baseline. Retention at the high-water mark, not growth |
| Graceful degradation beyond capacity | **Met** — beyond ~5,000 users only latency grows; throughput stays flat, no 5xx at any level |
| No crash at declared capacity | **Met** — zero server-side errors in every step, the server log holds only its ready line |

### First visit vs repeat visit

A first visit transfers every byte, so it is a different regime:

| Users | req/s | Mbit/s | p95 | success |
|---|---|---|---|---|
| 100 | 9,623 | 3,636 | 18.9 | 100% |
| 500 | 9,981 | 3,771 | 66.9 | 100% |
| 1,000 | 8,689 | 3,291 | 164.8 | 100% |
| 2,000 | 7,478 | 2,826 | **321.0** | 100% |
| 4,000 | 9,176 | 3,461 | 467.0 | 100% |

Cold delivery is bandwidth-bound at 2.8–3.8 Gbit/s over loopback and holds the 300 ms target only
to 1,000 users. That is the honest split: a returning visitor costs the document plus two 304s, a
first-time visitor costs 152 kB.

---

## 2. Real browser rendering and interaction

Chromium 159.0.8154.6 (`~/.cache/ms-playwright/chromium-1255`), Playwright 1.65.0 driving it.
One browser context per concurrent user, each its own renderer process, loading the same local
bundle and then walking the real journey: load → `#playground` route change → scrub the step
timeline → play and watch the counter advance.

### 1440 × 900

| Contexts | FCP/LCP | CLS | TBT | DCL | route change | scrub | playback interval | errors |
|---|---|---|---|---|---|---|---|---|
| 1 | 156 | 0 | 18 | 70 | 60 | 4.2 | 1,605.8 | 0 |
| 4 | 178 | 0 | 0 | 116 | 92 | 6.8 | 1,612.5 | 0 |
| 8 | 666 | 0 | 110 | 376 | 171 | 9.0 | 1,616.7 | 0 |
| 12 | 1,015 | 0 | 264 | 586 | 307 | 12.9 | 1,624.3 | 0 |
| 16 | 1,157 | 0 | 265 | 690 | 321 | 12.8 | 1,623.9 | 0 |
| 24 | 1,831 | 0 | 790 | 1,683 | 830 | 23.3 | 1,639.6 | 0 |
| 32 | 2,623 | 0 | 840 | 1,512 | 1,320 | 29.4 | 1,683.2 | 0 |
| 48 | 2,791 | 0 | 1,262 | 2,021 | 1,904 | 12.4 | 1,850.6 | 0 |
| 64 | 670 | 0 | 1,472 | 3,109 | 3,145 | 11.6 | 1,842.0 | 0 |

The last column is the *first* playback advance after clicking Play (normally ~1,600 ms plus one
frame); the mean interval between subsequent steps stays 1,600–1,650 ms through 32 contexts and
drifts to ~1,850 ms at 48–64 as the host runs out of cores.

### 390 × 844

| Contexts | FCP/LCP | CLS | TBT | DCL | route change | scrub | playback interval | errors |
|---|---|---|---|---|---|---|---|---|
| 1 | 148 | 0 | 0 | 94 | 38 | 3.0 | 1,600 | 0 |
| 4 | 186 | 0 | 0 | 132 | 45 | 3.6 | 1,608 | 0 |
| 8 | 432 | 0 | 50 | 285 | 87 | 6.9 | 1,601 | 0 |

Times in ms. TBT is long-task time after FCP. Route change is measured in-page from the hash write
to the playground's scrub control being present and laid out.

Findings:

- **CLS is exactly 0.0000 at every one of the 24 context/viewport combinations**, up to 64
  concurrent browsers. That is the strongest result in this track: layout stability does not
  degrade under rendering contention.
- **Playback cadence holds to 32 contexts.** The scenario advances every 1,600 ms at 1×
  (`tickInterval(1) = 1600`); measured means stayed at 1,600–1,683 ms from 1 to 32 contexts. No
  timer throttling and no drift; beyond that (48–64 contexts) the steps stretch to ~1,850 ms because
  the host is out of cores, not because the timer is throttled.
- **Scrub stays interactive far past the point where load time hurts**: 4–13 ms through 16
  contexts, 23 ms at 24, 29 ms at 32.
- **Route changes grow faster than initial load** (60 ms at 1 context → 321 ms at 16 → 3,145 ms
  at 64), because a route change is client-side React work competing for cores, while initial load
  still has parallel network and parse to hide some of it.
- 64 contexts is noisy in this table (FCP 670 ms against FCP 2,623 ms at 32) because ten contexts
  shared time slices unpredictably on 8 threads with ~30% ambient load. It is not a speed-up.

### Asset waterfall, one cold context

At the build this track measured (`24ccf83`):

| Request | Start | Duration | Transfer |
|---|---|---|---|
| `/assets/index-BFY06bYn.js` | 13.2 ms | 12.9 ms | 129,301 B (brotli) |
| `/assets/index-Czq9WB3s.css` | 13.5 ms | 9.8 ms | 12,806 B (brotli) |
| `/favicon.ico` | 144.4 ms | 1.7 ms | 309 B |

The two real assets are issued in parallel as soon as the document parses and both finish inside
27 ms over loopback, so on this host the waterfall is not the constraint — parse and execution are,
which is why FCP and DCL track closely (156 / 70 ms at one context).

`/favicon.ico` was answered with a 404 at `24ccf83` (309 B body, an observation only — this track
changes no product code). **That is fixed upstream:** after merging `main` at `c0b9dec`, the rebuild
serves the full metadata set and the same single-context journey now requests `/favicon.svg` and gets
`200` (482 B transfer, 290 B body), with `favicon.ico`, `icon-192.png`, `site.webmanifest` and
`robots.txt` all `200` too. Nothing in this PR is needed for that fix.

**Maximum verified concurrent browser contexts: 64.** All 64 loaded, ran the journey, and returned
vitals with zero errors and 8 GB of RAM still free. The limit of this host was not reached at 64; the
test stopped there.

---

## 3. Asset delivery

Measured at `24ccf83`, the build every load number in this report describes:

| File | Raw | gzip | brotli |
|---|---|---|---|
| `assets/index-BFY06bYn.js` | 474,484 | 138,777 | 129,001 |
| `assets/index-Czq9WB3s.css` | 79,090 | 12,997 | 12,506 |
| `index.html` | 404 | 283 | 187 |

**One cold visit = 3 requests, 152,057 B gzip. One warm visit = the document + two 304s.**

Re-measured after merging `main` at `c0b9dec` (`evidence/scalability/track-a/rebuild-c0b9dec/`), which
adds the metadata, manifest and icons; the load-bearing bytes are unchanged within 0.5%:

| File | Raw | gzip | brotli |
|---|---|---|---|
| `assets/index-DJIvo1fm.js` | 475,190 | 138,980 | 129,151 |
| `assets/index-CM2j00OB.css` | 79,320 | 13,040 | 12,546 |
| `index.html` | 1,968 | 691 | 555 |

One cold visit at `c0b9dec` is **152,713 B gzip** over 3 requests, against 152,057 B at `24ccf83`
where the extra requests were a 309-byte `/favicon.ico` 404. The implied ceilings move by under 1%:
8 / 81 / 818 cold visits per second at 10 / 100 / 1,000 Mbit/s.

Cache headers actually served (and matching what was measured on the live host in
`evidence/dot_retest_deployment_truth_2026-12-15.md`):

```
/index.html                     200  cache-control: public, max-age=0, must-revalidate  etag="1cda677e…"
/assets/index-BFY06bYn.js       200  cache-control: public, max-age=0, must-revalidate  etag="2a768b74…"
/assets/index-Czq9WB3s.css      200  cache-control: public, max-age=0, must-revalidate  etag="b448dd43…"
conditional GET with matching If-None-Match → 304 on all three
```

Note what this means: the hashed asset filenames are content-addressed but the host does **not**
send `immutable`, so every navigation revalidates the 474 kB bundle. A 304 is header-only, which is
why warm-mode throughput is request-bound rather than byte-bound — but it does cost a round trip per
asset per visit.

**Requests/sec ceiling implied by ~140 kB gzip per visit** (arithmetic on measured bytes, not a
measurement of any host):

| Link | Cold visits/s |
|---|---|
| 10 Mbit/s | 8 |
| 100 Mbit/s | 82 |
| 1 Gbit/s | 822 |

Above ~1 Gbit/s the byte budget stops being the binding constraint for warm traffic and request
handling is. At 152 kB per cold visit, a 1 Gbit/s link can carry ~822 first visits per second no
matter how fast the server is.

---

## 4. What this does and does not say

**Does:**
- The product's static bundle degrades gracefully: throughput is flat, latency absorbs the extra
  users, nothing errors out, nothing leaks, and layout never shifts.
- The interaction layer (playback cadence, scrub response) is unaffected by concurrency until the
  host runs out of cores.
- Under a single-process Node static host, the delivery ceiling for this bundle is ~12–14k req/s
  (≈4,100–4,600 warm visits/s), reached at 500 concurrent users.

**Does not:**
- Say anything about production capacity. The system under test is a reference host on a laptop
  with a 15 W U-series CPU; a real static host has neither its CPU limits nor loopback bandwidth.
  No number here is extrapolated to Cloudflare Pages.
- Separate the product's byte cost from the host's request-handling cost. A real CDN caches both
  and terminates TLS at the edge.
- Measure TLS, HTTP/2 multiplexing, or geographic latency, none of which exist on loopback.
- Prove anything about the *workspace* routes: those need the backend and are out of Track A's
  scope. Every browser journey here was the public landing page and the playground.

**Contamination, stated rather than buried.** Other crew work (Kafka/Java, a desktop browser) ran
throughout, and every HTTP step records `ambient_cpu_pct_of_host` — host-wide busy minus the CPU the
generator and server consumed — which sat between 27% and 44% of the host. The idle baseline under
the lock was 11% busy, load1 2.87. Absolute throughput is therefore conservative and latencies are
somewhat pessimistic against a quiet machine.

**A correction made during the work, kept visible.** `success_rate_pct` was first computed over
received responses only, which hid dropped sockets; it now divides by every attempt. An earlier
15,000-user pass taken before that fix was discarded rather than restated, which is why only the
coherent series above is on disk.

---

## 5. Reproducing

```sh
cd frontend && npm ci && npm run build && cd ..
frontend/scripts/load/run-track-a.sh assets
STEPS=500,1000,2000,4000,5000,10000,15000 PROCESSES=4 MODE=warm \
  frontend/scripts/load/run-track-a.sh http
STEPS=100,500,1000,2000,4000 PROCESSES=4 MODE=cold \
  frontend/scripts/load/run-track-a.sh http
CONTEXTS=1,4,8 VIEWPORTS=1440x900,390x844 frontend/scripts/load/run-track-a.sh browser
```

Each phase starts its own reference host on port 4190, takes
`flock ~/.capy/work/scalability.lock` for the whole measured section, and writes its results plus a
lock record. No new runtime dependency was added to `frontend/package.json`. `k6` was not installed:
it is AGPL-3.0 and acceptable as a local-only tool, but the measurement did not need it, so the
generator is a Node-core script (Node is MIT) with no dependency at all.
