#!/usr/bin/env bash
# Disposable probe: show what time-based retention actually guarantees.
#
# Phase A: retention.ms=2000 with a 1-hour segment roll. If retention were a per-record deadline,
#          the records would vanish after 2 s. They do not: the active segment is never eligible.
# Phase B: retention.ms=2000 with a 2-second segment roll. Records disappear only after the segment
#          is closed by the roll *and* the broker's periodic retention check runs (60 s in compose).
set -u
BS=localhost:9092
PY=${PY:-$HOME/.capy/work/venvs/gnar4/bin/python}
K=/opt/kafka/bin

probe() { # name retention_ms segment_ms sample_times...
  local topic="livelens.retention_probe_$1" ret=$2 seg=$3; shift 3
  docker exec livelens-kafka $K/kafka-topics.sh --bootstrap-server $BS --delete --topic "$topic" >/dev/null 2>&1
  sleep 2
  docker exec livelens-kafka $K/kafka-topics.sh --bootstrap-server $BS --create --topic "$topic" \
    --partitions 1 --replication-factor 1 \
    --config retention.ms="$ret" --config segment.bytes=1048576 --config segment.ms="$seg" 2>&1 | tail -1
  "$PY" - "$topic" <<'PYEOF'
import sys
from confluent_kafka import Producer
topic = sys.argv[1]
p = Producer({"bootstrap.servers": "localhost:9092"})
for i in range(400):
    p.produce(topic, key=f"k{i}".encode(), value=(f"record-{i:04d}-" + "x" * 80).encode())
print("producer flush remaining:", p.flush(20))
PYEOF
  local last=0
  for t in "$@"; do
    sleep $((t - last)); last=$t
    local e l segs
    e=$(docker exec livelens-kafka $K/kafka-get-offsets.sh --bootstrap-server $BS --topic "$topic" --time -2 2>/dev/null)
    l=$(docker exec livelens-kafka $K/kafka-get-offsets.sh --bootstrap-server $BS --topic "$topic" --time -1 2>/dev/null)
    segs=$(docker exec livelens-kafka sh -c "ls /var/lib/kafka/data/$topic-0/*.log 2>/dev/null | wc -l")
    echo "  t+${t}s $(date -u +%T): earliest=${e##*:} latest=${l##*:} log_segments=${segs}"
  done
  docker exec livelens-kafka $K/kafka-topics.sh --bootstrap-server $BS --delete --topic "$topic" >/dev/null 2>&1
}

echo "broker settings in effect:"
docker exec livelens-kafka $K/kafka-configs.sh --bootstrap-server $BS --entity-type brokers --entity-name 1 --describe --all 2>/dev/null \
  | tr ',' '\n' | grep -E "log.retention.check.interval.ms|log.roll.ms|log.segment.bytes" | sed 's/^ */  /'
echo
echo "phase A: retention.ms=2000, segment.ms=3600000 (active segment never rolls)"
probe a 2000 3600000 5 30 65 125
echo
echo "phase B: retention.ms=2000, segment.ms=2000 (segments roll every 2 s)"
probe b 2000 2000 5 30 65 125
