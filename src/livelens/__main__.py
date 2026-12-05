import argparse
import os
import socket
import stat
import uuid
from datetime import datetime, timezone

from livelens import bounded_sources, pipeline
from livelens.silver import Silver


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("source", "consumer", "usgs", "csv-check"))
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default=pipeline.BRONZE)
    parser.add_argument("--endpoint", default="https://stream.wikimedia.org/v2/stream/recentchange")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--source-db", default="livelens-source.sqlite3")
    parser.add_argument("--poll-db", default="livelens-usgs-poll.sqlite3")
    parser.add_argument("--db", default="livelens.sqlite3")
    parser.add_argument("--group", default="livelens-phase-b")
    parser.add_argument("--file")
    args = parser.parse_args()
    if args.mode == "source":
        if args.limit is not None and args.limit < 1:
            parser.error("--limit must be positive")
        state = pipeline.SourceState(args.source_db)
        try:
            count, cursor = pipeline.source(args.endpoint, pipeline.producer(args.bootstrap),
                                            os.environ.get("LIVELENS_USER_AGENT"), limit=args.limit,
                                            state=state, topic=args.topic)
            print(f"acknowledged={count} cursor_available={bool(cursor)}")
        finally:
            state.close()
    elif args.mode == "usgs":
        state = bounded_sources.PollState(args.poll_db)
        try:
            records = bounded_sources.poll_usgs(state=state, instance_id=str(uuid.uuid4()), host=socket.gethostname())
            client = pipeline.producer(args.bootstrap)
            for record in records:
                pipeline.send(client, args.topic, record)
            print(f"usgs_acknowledged={len(records)}")
        finally:
            state.close()
    elif args.mode == "csv-check":
        if not args.file:
            parser.error("csv-check requires --file")
        with open(args.file, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode):
                raise ValueError("CSV input must be a regular file")
            raw = stream.read(bounded_sources.MAX_DOCUMENT + 1)
            after = os.fstat(stream.fileno())
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise ValueError("CSV input changed during read")
        records = bounded_sources.csv_records(
            raw, received_at=datetime.now(timezone.utc),
            file_mtime=datetime.fromtimestamp(before.st_mtime, timezone.utc),
            instance_id=str(uuid.uuid4()), host=socket.gethostname(),
        )
        print(f"csv_admitted={len(records)} published=0")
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
    main()
