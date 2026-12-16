#!/usr/bin/env python3
"""Burst/concurrency probe: fire N simultaneous GETs to measure the API's
concurrency ceiling (max_inflight) and how it surfaces the excess (503 vs 429).

  python scripts/load/burst_probe.py --n 100 --path /health/snapshot --out out.json
"""
import argparse, http.client, json, threading, time, urllib.parse

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://127.0.0.1:18010")
ap.add_argument("--n", type=int, default=100)
ap.add_argument("--path", default="/health/snapshot")
ap.add_argument("--out", required=True)
a = ap.parse_args()
u = urllib.parse.urlsplit(a.base)
res, lock, barrier = [], threading.Lock(), threading.Barrier(a.n)

def go():
    c = http.client.HTTPConnection(u.hostname, u.port, timeout=30)
    barrier.wait()
    t = time.time()
    try:
        c.request("GET", a.path); r = c.getresponse(); r.read()
        with lock: res.append((r.status, (time.time()-t)*1000))
    except Exception as e:
        with lock: res.append((type(e).__name__, (time.time()-t)*1000))
    finally:
        c.close()

ts = [threading.Thread(target=go) for _ in range(a.n)]
[t.start() for t in ts]; [t.join() for t in ts]
counts = {}
for s, _ in res: counts[str(s)] = counts.get(str(s), 0) + 1
ok = sorted(l for s, l in res if s == 200)
json.dump({"n": a.n, "path": a.path, "status_counts": counts, "ok": len(ok),
           "ok_latency_ms": {"max": round(ok[-1],1) if ok else None,
                             "p50": round(ok[len(ok)//2],1) if ok else None}},
          open(a.out, "w"), indent=2)
print(json.dumps({"n": a.n, "status_counts": counts, "ok": len(ok)}))
