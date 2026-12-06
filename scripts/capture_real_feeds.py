#!/usr/bin/env python3
"""Record bounded, non-personal arrival captures from the two real feeds.

This is the V1-09 capture tool. It is deliberately narrow:

- Wikimedia RecentChanges over EventStreams (SSE), one serial connection.
- USGS earthquakes summary GeoJSON, polled at the feed's 60 s cache cadence.
- USGS earthquakes summary CSV, read as a bounded document (end-of-input).

What is stored is an *arrival* record, not the feed: a monotone offset, a wall
clock, the event's public identity and time, and the frame/row size. Wikimedia's
personal-data fields (``user``, ``comment``, ``parsedcomment``) and free text are
dropped on purpose; the capture contains only public, non-personal data.

The User-Agent is read from ``LIVELLENS_USER_AGENT`` and is never written to any
capture or manifest (it may contain a contact address). The tool refuses to run
without an approved-looking agent, so no email is ever hardcoded here.

Usage:
  python3 scripts/capture_real_feeds.py wikimedia --seconds 390 --out evidence/captures
  python3 scripts/capture_real_feeds.py usgs --polls 21 --interval 60 --out evidence/captures
  python3 scripts/capture_real_feeds.py usgs-csv --snapshots 3 --interval 60 --out evidence/captures
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

WIKIMEDIA_URL = "https://stream.wikimedia.org/v2/stream/recentchange"
USGS_GEOJSON_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson"
USGS_CSV_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.csv"
MAX_BODY = 1024 * 1024

SCHEMA = "livelens.real_feed_capture/1"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def approved_user_agent() -> str:
    ua = os.environ.get("LIVELLENS_USER_AGENT", "").strip()
    if not ua:
        raise SystemExit(
            "LIVELLENS_USER_AGENT is not set. Wikimedia requires a real contact in the "
            "User-Agent; set it to e.g. 'LiveLens/0.1 (+https://...; you@example.org)'."
        )
    low = ua.lower()
    if "livelens/" not in low:
        raise SystemExit(
            "LIVELLENS_USER_AGENT must name the product as 'LiveLens/<version>'."
        )
    has_email = "@" in ua
    has_url = "http://" in low or "https://" in low
    if not (has_email or has_url):
        raise SystemExit(
            "LIVELLENS_USER_AGENT must carry a contact: an email address or an "
            "http(s) URL, e.g. 'LiveLens/0.1 (+https://...; you@example.org)'."
        )
    if "example.invalid" in low or "example.com" in low:
        raise SystemExit("LIVELLENS_USER_AGENT carries a placeholder contact; use the approved one.")
    return ua


def open_output(out_dir: str, stem: str):
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f"{stem}.jsonl")
    tmp = path + ".tmp"
    fh = open(tmp, "w", encoding="utf-8")
    return fh, tmp, path


def finish(fh, tmp: str, path: str) -> dict:
    fh.flush()
    os.fsync(fh.fileno())
    fh.close()
    os.replace(tmp, path)
    size = os.path.getsize(path)
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return {"path": path, "size_bytes": size, "sha256": digest.hexdigest()}


def write_manifest(path: str, manifest: dict) -> str:
    mpath = path.rsplit(".jsonl", 1)[0] + ".manifest.json"
    with open(mpath, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1, sort_keys=False)
        f.write("\n")
    return mpath


# ---------------------------------------------------------------- Wikimedia SSE
def _parse_sse_frame(payload: str):
    try:
        event = json.loads(payload)
    except json.JSONDecodeError:
        return None
    if not isinstance(event, dict) or not isinstance(event.get("meta"), dict):
        return None
    return event


def capture_wikimedia(seconds: float, out_dir: str) -> dict:
    ua = approved_user_agent()
    started = utc_now()
    stem = "wikimedia_sse_" + started.strftime("%Y-%m-%dT%H%M%SZ")
    fh, tmp, path = open_output(out_dir, stem)
    session_start = time.monotonic()
    t0 = None  # window origin is the first delivered frame, not the TCP handshake
    handshake_s = None
    ended = started
    counters = {"events": 0, "canary": 0, "parse_errors": 0, "frames": 0, "bytes": 0, "last_a": 0.0}
    http_status = None
    content_type = None
    error = None
    last_event_id = None
    connections = []
    rng = random.Random()

    attempt = 0
    empty_attempts = 0
    while counters["last_a"] < seconds - 1 and attempt < 20:
        attempt += 1
        conn = {"attempt": attempt, "start_s": round(time.monotonic() - (t0 or session_start), 3)}
        prev_events = counters["events"]
        headers = {"User-Agent": ua, "Accept": "text/event-stream", "Cache-Control": "no-cache"}
        if last_event_id:
            headers["Last-Event-ID"] = last_event_id
        req = urllib.request.Request(WIKIMEDIA_URL, headers=headers)
        data_lines = []
        frame_id = {"value": last_event_id}

        def emit(now_mono: float, now_wall: datetime) -> None:
            nonlocal t0, handshake_s, last_event_id
            payload = "\n".join(data_lines)
            data_lines.clear()
            if not payload:
                return
            if t0 is None:
                t0 = now_mono
                handshake_s = round(now_mono - session_start, 3)
            counters["frames"] += 1
            if frame_id["value"]:
                last_event_id = frame_id["value"]
            event = _parse_sse_frame(payload)
            if event is None:
                counters["parse_errors"] += 1
                return
            meta = event["meta"]
            canary = meta.get("domain") == "canary"
            rec = {
                "a": round(now_mono - t0, 6),
                "w": iso(now_wall),
                "et": meta.get("dt"),
                "eid": event.get("id"),
                "mid": meta.get("id"),
                "dom": meta.get("domain"),
                "ty": event.get("type"),
                "ns": event.get("namespace"),
                "bot": 1 if event.get("bot") else 0,
                "b": len(payload.encode("utf-8")),
                "can": 1 if canary else 0,
            }
            fh.write(json.dumps(rec, separators=(",", ":")) + "\n")
            counters["events"] += 1
            counters["canary"] += 1 if canary else 0
            counters["bytes"] += rec["b"]
            counters["last_a"] = rec["a"]

        try:
            with urllib.request.urlopen(req, timeout=40) as resp:
                http_status = resp.status
                content_type = resp.headers.get("Content-Type")
                conn.update({"status": resp.status, "content_type": content_type})
                for raw in resp:
                    now_mono = time.monotonic()
                    if t0 is not None and now_mono - t0 >= seconds:
                        break
                    if t0 is None and now_mono - session_start > seconds + 120:
                        error = error or "no frame within the handshake budget"
                        break
                    line = raw.decode("utf-8", "replace").rstrip("\r\n")
                    if not line:
                        emit(now_mono, utc_now())
                    elif line.startswith("data:"):
                        data_lines.append(line[5:].lstrip())
                    elif line.startswith("id:"):
                        frame_id["value"] = line[3:].strip()
                    # 'event:' and ':' keepalive lines carry no arrival semantics here.
        except urllib.error.HTTPError as exc:
            error = error or f"HTTP {exc.code}"
            http_status = exc.code
            conn["error"] = f"HTTP {exc.code}"
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            error = error or f"{type(exc).__name__}: {exc}"
            conn["error"] = type(exc).__name__
        finally:
            ended = utc_now()
            conn["end_s"] = round(time.monotonic() - (t0 or session_start), 3)
            conn["events"] = counters["events"] - prev_events
            connections.append(conn)
        empty_attempts = empty_attempts + 1 if counters["events"] == prev_events else 0
        if counters["last_a"] >= seconds - 1 or empty_attempts >= 2:
            break
        time.sleep(1.0 + rng.uniform(0.0, 0.5))

    digest = finish(fh, tmp, path)
    elapsed = round(time.monotonic() - session_start, 3)
    manifest = {
        "schema": SCHEMA,
        "source_id": "wikimedia.recentchange",
        "transport": "SSE",
        "endpoint": WIKIMEDIA_URL,
        "captured_utc_start": iso(started),
        "captured_utc_end": iso(ended),
        "duration_s": elapsed,
        "handshake_s": handshake_s,
        "arrival_span_s": counters.get("last_a", 0.0),
        "clock": "time.monotonic offset from first delivered frame; wall clock UTC per event",
        "http_status": http_status,
        "content_type": content_type,
        "error": error,
        "connections": connections,
        "user_agent": "LIVELLENS_USER_AGENT (value not recorded)",
        "fields_kept": ["a", "w", "et", "eid", "mid", "dom", "ty", "ns", "bot", "b", "can"],
        "fields_dropped": ["user", "comment", "parsedcomment", "title", "revision", "length"],
        "counts": counters,
        "ended_early": counters.get("last_a", 0.0) < seconds - 2,
        **digest,
    }
    write_manifest(path, manifest)
    print(json.dumps(manifest, indent=1))
    return manifest


# ------------------------------------------------------------------- USGS GeoJSON
def _get(url: str, ua: str, accept: str):
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": accept})
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = resp.read(MAX_BODY + 1)
        headers = {k.lower(): v for k, v in resp.headers.items()}
        return resp.status, headers, body


def capture_usgs(polls: int, interval: float, out_dir: str) -> dict:
    ua = approved_user_agent()
    started = utc_now()
    stem = "usgs_geojson_" + started.strftime("%Y-%m-%dT%H%M%SZ")
    fh, tmp, path = open_output(out_dir, stem)
    t0 = time.monotonic()
    poll_rows = []
    total_features = 0
    seen_ids = set()
    duplicates = 0
    error = None
    last_start = None
    skipped_slots = 0
    for i in range(polls):
        late_s = 0.0
        if last_start is not None:
            # Cadence is measured from the previous request, never from a fixed
            # grid: a clock jump (device suspend) skips slots, it never triggers
            # a catch-up burst of requests.
            target = last_start + interval
            now = time.monotonic()
            wait = target - now
            if wait > 0:
                time.sleep(wait)
            else:
                missed = int((now - target) // interval) + 1
                skipped_slots += missed
                late_s = round(now - target, 3)
        requested = time.monotonic()
        last_start = requested
        requested_wall = utc_now()
        row = {"index": i, "requested_s": round(requested - t0, 3),
               "wall": iso(requested_wall), "late_s": late_s}
        try:
            status, headers, body = _get(USGS_GEOJSON_URL, ua, "application/geo+json")
            doc = json.loads(body.decode("utf-8"))
            features = doc.get("features") or []
            parse_now = time.monotonic()
            for feat in features:
                if not isinstance(feat, dict):
                    continue
                props = feat.get("properties") or {}
                fid = feat.get("id")
                rec = {
                    "a": round(time.monotonic() - t0, 6),
                    "w": iso(utc_now()),
                    "id": fid,
                    "t": props.get("time"),
                    "u": props.get("updated"),
                    "m": props.get("mag"),
                }
                fh.write(json.dumps(rec, separators=(",", ":")) + "\n")
                total_features += 1
                if fid in seen_ids:
                    duplicates += 1
                seen_ids.add(fid)
            row.update({
                "status": status,
                "cache_control": headers.get("cache-control"),
                "content_type": headers.get("content-type"),
                "doc_bytes": len(body),
                "doc_sha256": hashlib.sha256(body).hexdigest(),
                "features": len(features),
                "parse_ms": round((time.monotonic() - parse_now) * 1000, 3),
            })
        except urllib.error.HTTPError as exc:
            row.update({"status": exc.code, "error": f"HTTP {exc.code}"})
            error = error or f"poll {i}: HTTP {exc.code}"
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            row.update({"status": None, "error": f"{type(exc).__name__}: {exc}"})
            error = error or f"poll {i}: {type(exc).__name__}"
        poll_rows.append(row)
        print(f"poll {i + 1}/{polls} at {row['requested_s']}s: {row.get('features', 'fail')} features",
              file=sys.stderr)

    elapsed = round(time.monotonic() - t0, 3)
    digest = finish(fh, tmp, path)
    manifest = {
        "schema": SCHEMA,
        "source_id": "usgs.earthquake.summary",
        "transport": "HTTP_POLL",
        "endpoint": USGS_GEOJSON_URL,
        "captured_utc_start": iso(started),
        "captured_utc_end": iso(utc_now()),
        "duration_s": elapsed,
        "poll_interval_s": interval,
        "clock": "time.monotonic offset; one arrival per feature at parse time",
        "error": error,
        "user_agent": "LIVELLENS_USER_AGENT (value not recorded)",
        "fields_kept": ["a", "w", "id", "t", "u", "m"],
        "fields_dropped": ["geometry", "place", "url", "detail", "every other property"],
        "polls": poll_rows,
        "skipped_slots": skipped_slots,
        "counts": {"events": total_features, "duplicate_feature_ids": duplicates},
        **digest,
    }
    write_manifest(path, manifest)
    print(json.dumps({k: v for k, v in manifest.items() if k != "polls"}, indent=1))
    return manifest


# ---------------------------------------------------------------------- USGS CSV
def capture_usgs_csv(snapshots: int, interval: float, out_dir: str) -> dict:
    ua = approved_user_agent()
    started = utc_now()
    stem = "usgs_csv_" + started.strftime("%Y-%m-%dT%H%M%SZ")
    fh, tmp, path = open_output(out_dir, stem)
    t0 = time.monotonic()
    rows = []
    total = 0
    error = None
    for i in range(snapshots):
        target = t0 + i * interval
        wait = target - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        requested = time.monotonic()
        meta = {"index": i, "requested_s": round(requested - t0, 3), "wall": iso(utc_now())}
        try:
            status, headers, body = _get(USGS_CSV_URL, ua, "text/csv")
            import csv
            import io
            text = body.decode("utf-8")
            reader = csv.DictReader(io.StringIO(text))
            n = 0
            for r in reader:
                rec = {
                    "a": round(time.monotonic() - t0, 6),
                    "w": iso(utc_now()),
                    "id": r.get("id"),
                    "t": r.get("time"),
                    "u": r.get("updated"),
                    "m": r.get("mag"),
                    "snap": i,
                }
                fh.write(json.dumps(rec, separators=(",", ":")) + "\n")
                n += 1
            total += n
            meta.update({"status": status, "doc_bytes": len(body),
                         "doc_sha256": hashlib.sha256(body).hexdigest(), "rows": n,
                         "cache_control": headers.get("cache-control")})
        except urllib.error.HTTPError as exc:
            meta.update({"status": exc.code, "error": f"HTTP {exc.code}"})
            error = error or f"snapshot {i}: HTTP {exc.code}"
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            meta.update({"status": None, "error": f"{type(exc).__name__}: {exc}"})
            error = error or f"snapshot {i}: {type(exc).__name__}"
        rows.append(meta)
        print(f"snapshot {i + 1}/{snapshots}: {meta.get('rows', 'fail')} rows", file=sys.stderr)
    elapsed = round(time.monotonic() - t0, 3)
    digest = finish(fh, tmp, path)
    manifest = {
        "schema": SCHEMA,
        "source_id": "usgs.earthquake.summary.csv",
        "transport": "FILE_STATIC",
        "endpoint": USGS_CSV_URL,
        "captured_utc_start": iso(started),
        "captured_utc_end": iso(utc_now()),
        "duration_s": elapsed,
        "snapshot_interval_s": interval,
        "clock": "time.monotonic offset; whole document read before EOF",
        "bounded_complete": True,
        "error": error,
        "user_agent": "LIVELLENS_USER_AGENT (value not recorded)",
        "fields_kept": ["a", "w", "id", "t", "u", "m", "snap"],
        "fields_dropped": ["place", "coordinates", "errors", "every other column"],
        "snapshots": rows,
        "counts": {"events": total},
        **digest,
    }
    write_manifest(path, manifest)
    print(json.dumps({k: v for k, v in manifest.items() if k != "snapshots"}, indent=1))
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", choices=["wikimedia", "usgs", "usgs-csv"])
    ap.add_argument("--out", default="evidence/captures")
    ap.add_argument("--seconds", type=float, default=390.0, help="wikimedia capture length")
    ap.add_argument("--polls", type=int, default=21, help="usgs poll count")
    ap.add_argument("--snapshots", type=int, default=3, help="usgs-csv snapshot count")
    ap.add_argument("--interval", type=float, default=60.0)
    a = ap.parse_args()
    if a.source == "wikimedia":
        m = capture_wikimedia(a.seconds, a.out)
    elif a.source == "usgs":
        m = capture_usgs(a.polls, a.interval, a.out)
    else:
        m = capture_usgs_csv(a.snapshots, a.interval, a.out)
    if m.get("error"):
        return 2
    if a.source == "wikimedia" and m.get("ended_early"):
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
