import argparse
import os
import socket
import stat
import sys
import uuid
from datetime import datetime, timezone

from livelens import bounded_sources, csv_ingest, pipeline
from livelens.silver import Silver


def open_regular_csv(path):
    """Open each path component without following symlinks; reject special files without blocking."""
    if not hasattr(os, "O_NOFOLLOW") or not hasattr(os, "O_NONBLOCK"):
        raise RuntimeError("safe CSV open is unsupported on this platform")
    parts = [part for part in path.split("/") if part not in ("", ".")]
    if not parts or ".." in parts:
        raise ValueError("CSV path must not contain parent traversal")
    directory = os.open("/" if path.startswith("/") else ".", os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        for part in parts[:-1]:
            next_dir = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=directory)
            os.close(directory)
            directory = next_dir
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=directory)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise ValueError("CSV input must be a regular file")
            return os.fdopen(fd, "rb")
        except BaseException:
            os.close(fd)
            raise
    finally:
        os.close(directory)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("source", "consumer", "usgs", "csv-check", "csv-ingest"))
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default=pipeline.BRONZE)
    parser.add_argument("--endpoint", default="https://stream.wikimedia.org/v2/stream/recentchange")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--source-db", default="livelens-source.sqlite3")
    parser.add_argument("--poll-db", default="livelens-usgs-poll.sqlite3")
    parser.add_argument("--db", default="livelens.sqlite3")
    parser.add_argument("--group", default="livelens-phase-b")
    parser.add_argument("--quarantine-topic", default=pipeline.QUARANTINE_TOPIC,
                        help="bounded topic for pre-Bronze rejections (reason code and digest only)")
    parser.add_argument("--file")
    parser.add_argument("--csv-state", help="CSV state database (default: under LIVELENS_LOCAL_ROOT)")
    parser.add_argument("--spool-dir", help="CSV spool directory (default: under LIVELENS_LOCAL_ROOT)")
    parser.add_argument("--confirm-local-csv", "--confirm-publish", dest="confirm_publish",
                        action="store_true",
                        help="confirm publishing validated CSV to the operator-configured broker")
    args = parser.parse_args()
    if args.mode == "source":
        if args.limit is not None and args.limit < 1:
            parser.error("--limit must be positive")
        state = pipeline.SourceState(args.source_db)
        try:
            count, cursor = pipeline.source(args.endpoint, pipeline.producer(args.bootstrap),
                                            os.environ.get("LIVELENS_USER_AGENT"), limit=args.limit,
                                            state=state, topic=args.topic,
                                            quarantine_topic=args.quarantine_topic or None)
            print(f"acknowledged={count} cursor_available={bool(cursor)}")
        finally:
            state.close()
    elif args.mode == "usgs":
        state = bounded_sources.PollState(args.poll_db)
        try:
            records = bounded_sources.poll_usgs(state=state, instance_id=str(uuid.uuid4()), host=socket.gethostname())
            try:
                client = pipeline.producer(args.bootstrap)
            except Exception:
                state.failed(bounded_sources.USGS_URL, "producer_initialization")
                raise
            bounded_sources.publish_usgs(records, state=state, producer=client, topic=args.topic)
            print(f"usgs_acknowledged={len(records)}")
        finally:
            state.close()
    elif args.mode in ("csv-check", "csv-ingest"):
        if not args.file:
            parser.error("CSV mode requires --file")
        if args.mode == "csv-ingest" and not args.confirm_publish:
            parser.error("csv-ingest requires --confirm-publish")
        with open_regular_csv(args.file) as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode):
                raise ValueError("CSV input must be a regular file")
            raw = stream.read(bounded_sources.MAX_DOCUMENT + 1)
            after = os.fstat(stream.fileno())
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise ValueError("CSV input changed during read")
        options = dict(received_at=datetime.now(timezone.utc),
                       file_mtime=datetime.fromtimestamp(before.st_mtime, timezone.utc),
                       instance_id=str(uuid.uuid4()), host=socket.gethostname())
        if args.mode == "csv-check":
            records = bounded_sources.csv_records(raw, **options)
            print(f"csv_admitted={len(records)} published=0")
        else:
            try:
                csv_state, spool_dir = csv_ingest.resolve_paths(args.csv_state, args.spool_dir)
            except ValueError as exc:
                parser.error(str(exc))
            state = csv_ingest.CsvState(csv_state)
            try:
                try:
                    count = csv_ingest.publish_csv(raw, state=state, spool_dir=spool_dir, producer=pipeline.producer(args.bootstrap),
                                                   topic=args.topic, **options)
                except ValueError as exc:
                    state.reject(str(exc))
                    raise
                print(f"csv_acknowledged={count} published=1")
            finally:
                state.close()
    else:
        db = Silver(args.db)
        client = pipeline.consumer(args.bootstrap, args.group, args.topic)
        try:
            while True:
                pipeline.consume_one(client, db)
        finally:
            client.close()
            db.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        if len(sys.argv) > 1 and sys.argv[1] in ("csv-check", "csv-ingest"):
            reason = " ".join(str(exc).split())[:200]
            print(f"CSV operation failed: {reason or type(exc).__name__}", file=sys.stderr)
            sys.exit(1)
        raise
