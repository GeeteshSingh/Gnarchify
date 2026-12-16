#!/usr/bin/env bash
# Track D failure-injection helpers (bounded, restored). Each action is safe to
# repeat and only touches THIS thread's containers (project gnar70ls) or a
# process id you pass in explicitly — never another stack.
#
#   scripts/load/failure_inject.sh broker-down      # stop gnar70ls-kafka
#   scripts/load/failure_inject.sh broker-up        # start it and wait healthy
#   scripts/load/failure_inject.sh pause-consumer <pid> [seconds]   # SIGSTOP then SIGCONT
#   scripts/load/failure_inject.sh kill-consumer  <pid>             # SIGKILL (crash)
#   scripts/load/failure_inject.sh mem                 # host memory snapshot
set -euo pipefail
case "${1:?action}" in
  broker-down) docker stop gnar70ls-kafka >/dev/null && echo "broker stopped at $(date -u +%FT%TZ)" ;;
  broker-up)
    docker start gnar70ls-kafka >/dev/null
    for _ in $(seq 1 60); do
      s=$(docker inspect --format '{{.State.Health.Status}}' gnar70ls-kafka 2>/dev/null || echo none)
      [ "$s" = healthy ] && { echo "broker healthy at $(date -u +%FT%TZ)"; exit 0; }
      sleep 2
    done
    echo "broker did not become healthy" >&2; exit 1 ;;
  pause-consumer)
    pid=${2:?pid}; secs=${3:-10}
    kill -STOP "$pid"; echo "paused consumer $pid at $(date -u +%FT%TZ)"
    sleep "$secs"; kill -CONT "$pid"; echo "resumed consumer $pid at $(date -u +%FT%TZ)" ;;
  kill-consumer) kill -KILL "${2:?pid}" && echo "killed consumer ${2}" ;;
  mem) free -m; echo; docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' gnar70ls-kafka ;;
  *) echo "unknown action $1" >&2; exit 2 ;;
esac
