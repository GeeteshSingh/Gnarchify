import argparse
import os

from livelens import pipeline
from livelens.silver import Silver


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("source", "consumer"))
    parser.add_argument("--bootstrap", default="localhost:9092")
    parser.add_argument("--topic", default=pipeline.BRONZE)
    parser.add_argument("--endpoint", default="https://stream.wikimedia.org/v2/stream/recentchange")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--source-db", default="livelens-source.sqlite3")
    parser.add_argument("--db", default="livelens.sqlite3")
    parser.add_argument("--group", default="livelens-phase-b")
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
