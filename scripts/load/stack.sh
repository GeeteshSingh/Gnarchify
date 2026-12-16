#!/usr/bin/env bash
# Isolated infrastructure for the GNAR-70 scalability runs.
#
# Brings up (or tears down) ONLY this thread's Kafka broker on its own compose
# project and dedicated ports, so it never touches the livelens/threadwise stacks
# or the shared 9092 broker. The API and consumers are started by the individual
# harnesses (pipeline_bench.py, api_load.py) so each run controls its own DB.
#
#   scripts/load/stack.sh up      # start broker on 127.0.0.1:19193 (project gnar70ls)
#   scripts/load/stack.sh down    # stop it (volume preserved)
#   scripts/load/stack.sh nuke    # stop and delete the broker volume
set -euo pipefail
# Registry (Apicurio) side-car is not started here, but docker-compose.local.yml
# interpolates its two variables for every service, so they must be defined.
REGISTRY_PORT=18083
REGISTRY_CONTAINER=gnar70ls-apicurio
export LIVELENS_PROJECT=gnar70ls
export LIVELENS_KAFKA_PORT=19193
export LIVELENS_KAFKA_CONTAINER=gnar70ls-kafka
export LIVELENS_KAFKA_VOLUME=gnar70ls-kafka-data
export LIVELENS_APICURIO_PORT="$REGISTRY_PORT"
export LIVELENS_APICURIO_CONTAINER="$REGISTRY_CONTAINER"
cd "$(dirname "$0")/../.."
compose() { docker compose -p gnar70ls -f docker-compose.yml -f docker-compose.local.yml "$@"; }
case "${1:-up}" in
  up)   compose up -d kafka
        for _ in $(seq 1 60); do
          if docker inspect --format '{{.State.Health.Status}}' gnar70ls-kafka 2>/dev/null | grep -q healthy; then
            echo "kafka healthy on 127.0.0.1:${LIVELENS_KAFKA_PORT}"; exit 0; fi
          sleep 2; done
        echo "kafka did not become healthy" >&2; exit 1 ;;
  down) compose down ;;
  nuke) compose down -v ;;
  *) echo "usage: $0 up|down|nuke" >&2; exit 2 ;;
esac
