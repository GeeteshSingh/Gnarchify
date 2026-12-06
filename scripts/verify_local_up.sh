#!/usr/bin/env bash
# Verify the isolated local run: start, live health, graceful stop, volume preservation.
# Requires: docker, the project virtualenv, LIVELENS_USER_AGENT when source=wikimedia.
# Uses a unique project name and ports so it never touches another LiveLens run.
set -euo pipefail

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PY=${LIVELENS_PYTHON:-python3}
PROJECT=${LIVELENS_PROJECT:-livelens-verify}
KAFKA_PORT=${LIVELENS_KAFKA_PORT:-9192}
API_PORT=${LIVELENS_API_PORT:-8000}
SOURCE=${LIVELENS_SOURCE:-wikimedia}

cd "$ROOT"
export LIVELENS_PROJECT=$PROJECT LIVELENS_KAFKA_PORT=$KAFKA_PORT LIVELENS_API_PORT=$API_PORT
export LIVELENS_SOURCE=$SOURCE LIVELENS_DATA_MODE=${LIVELENS_DATA_MODE:-live}

echo "\$ LIVELENS_PROJECT=$PROJECT LIVELENS_KAFKA_PORT=$KAFKA_PORT LIVELENS_API_PORT=$API_PORT LIVELENS_SOURCE=$SOURCE python scripts/local_up.py"
"$PY" scripts/local_up.py > /tmp/livelens_up.log 2>&1 &
UP=$!
ready=0
for _ in $(seq 1 90); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$API_PORT/health" >/dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$UP" 2>/dev/null; then break; fi
  sleep 2
done
if [ "$ready" != 1 ]; then
  echo "api_ready=0"
  cat /tmp/livelens_up.log
  kill -INT "$UP" 2>/dev/null || true
  wait "$UP" 2>/dev/null || true
  "$PY" scripts/local_up.py --down >/dev/null 2>&1 || true
  exit 1
fi

echo "api_ready=1"
sleep 10
echo "--- GET /health"
curl -fsS --max-time 5 "http://127.0.0.1:$API_PORT/health"
echo
echo "--- GET /metrics/windows"
curl -fsS --max-time 5 "http://127.0.0.1:$API_PORT/metrics/windows"
echo
echo "--- GET /provenance"
curl -fsS --max-time 5 "http://127.0.0.1:$API_PORT/provenance"
echo
echo "--- supervisor contract"
cat /tmp/livelens_up.log
echo "--- SIGINT"
kill -INT "$UP"
wait "$UP"
echo "supervisor_exit=$?"
echo "--- status after stop (expected exit 1)"
"$PY" scripts/local_up.py --status || echo "status_exit=$?"
echo "--- down (volumes preserved)"
"$PY" scripts/local_up.py --down
echo "--- volume present"
docker volume ls --format '{{.Name}}' | grep -q "^${PROJECT}-kafka-data$" && echo "volume=${PROJECT}-kafka-data"
