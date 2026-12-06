#!/usr/bin/env bash
# Fresh-clone verification for LiveLens (AC-V1-01 / V1-19 evidence).
#
# Clones this repository into a throwaway directory, builds a virtualenv from the committed
# requirements there (nothing is reused from an existing checkout), follows the README quickstart to
# bring up the isolated local stack with LIVELENS_SOURCE=none on ports that are free, polls /health,
# then tears the run down. It never touches another compose project: the run gets its own
# LIVELENS_PROJECT, its own ports, and its own volume, and teardown runs `local_up.py --down` plus a
# scoped `docker compose down` for that project only.
#
#   bash scripts/verify_fresh_clone.sh [--source <path>] [--ref <branch|sha>]
#
# Defaults: --source is this script's own repository, --ref is the current HEAD. Output is the raw
# transcript; redirect it to a file under evidence/ and keep that as the record.
#
# Environment: FRESH_CLONE_KEEP=1 keeps the clone directory for inspection. Requires git, python3
# with venv, and Docker with Compose. Exits non-zero naming the step that failed.

set -uo pipefail

START=$(date +%s)
SOURCE=""
REF=""
PROJECT="fresh-$(date +%s)"
WORK=""
SUPERVISOR_PID=""
FAILED=""
LOCAL_ROOT=""
PRE_EXISTING=""

while [ $# -gt 0 ]; do
    case "$1" in
        --source) SOURCE="${2:?--source needs a path}"; shift 2 ;;
        --ref) REF="${2:?--ref needs a revision}"; shift 2 ;;
        -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
    esac
done

step() { printf '\n== [+%ss] %s\n' "$(( $(date +%s) - START ))" "$*"; }
fail() { FAILED="$1"; printf '\nFAILED: %s\n' "$1" >&2; }
port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# Four distinct ports, each free on loopback: the supervisor refuses duplicates.
ALLOC=""
alloc_port() {
    local port=$2 candidate
    while :; do
        candidate=1
        for used in $ALLOC; do [ "$used" = "$port" ] && candidate=0; done
        if [ "$candidate" = 1 ] && port_free "$port"; then break; fi
        port=$((port + 1))
    done
    ALLOC="$ALLOC $port"
    printf -v "$1" '%s' "$port"
}
alloc_port API_PORT $((8000 + RANDOM % 400))
alloc_port KAFKA_PORT $((9200 + RANDOM % 400))
alloc_port REPLAY_PORT $((9700 + RANDOM % 100))
alloc_port APICURIO_PORT $((9800 + RANDOM % 100))

# Exported once so every supervisor and compose call below targets THIS project: the supervisor
# reads these to pick its compose project, container and volume names. Values mirror
# livelens.local_run.compose_env.
LIVELENS_PROJECT="$PROJECT"
LIVELENS_API_PORT="$API_PORT"
LIVELENS_KAFKA_PORT="$KAFKA_PORT"
LIVELENS_REPLAY_PORT="$REPLAY_PORT"
LIVELENS_APICURIO_PORT="$APICURIO_PORT"
LIVELENS_KAFKA_CONTAINER="$PROJECT-kafka"
LIVELENS_KAFKA_VOLUME="$PROJECT-kafka-data"
LIVELENS_APICURIO_CONTAINER="$PROJECT-apicurio"
LIVELENS_SOURCE=none
export LIVELENS_PROJECT LIVELENS_API_PORT LIVELENS_KAFKA_PORT LIVELENS_REPLAY_PORT \
    LIVELENS_APICURIO_PORT LIVELENS_KAFKA_CONTAINER LIVELENS_KAFKA_VOLUME LIVELENS_APICURIO_CONTAINER \
    LIVELENS_SOURCE

cleanup() {
    if [ -n "$SUPERVISOR_PID" ]; then
        step "teardown: supervisor --down (project $PROJECT, volumes preserved)"
        .venv/bin/python scripts/local_up.py --down 2>&1
        kill "$SUPERVISOR_PID" 2>/dev/null
        wait "$SUPERVISOR_PID" 2>/dev/null
    fi
    if [ -n "$WORK" ]; then
        step "teardown: scoped compose down for project $PROJECT"
        docker compose -p "$PROJECT" -f docker-compose.yml -f docker-compose.local.yml \
            --profile registry down --remove-orphans 2>&1
        LEFTOVER=$(docker ps -a --format '{{.Names}}' | grep -c "^$PROJECT-")
        if [ "$LEFTOVER" -ne 0 ]; then
            docker ps -a --format '{{.Names}}' | grep "^$PROJECT-"
            fail "containers of project $PROJECT survived teardown"
        else
            echo "no containers from project $PROJECT remain"
        fi
        docker volume rm "$PROJECT-kafka-data" >/dev/null 2>&1 && echo "removed volume $PROJECT-kafka-data"
        [ -n "$LOCAL_ROOT" ] && rm -rf "$LOCAL_ROOT"
        if [ "${FRESH_CLONE_KEEP:-0}" = "1" ]; then
            echo "kept clone at $WORK"
        else
            cd /
            rm -rf "$WORK"
        fi
    fi
    step "other compose projects untouched"
    if [ -n "$PRE_EXISTING" ]; then
        echo "$PRE_EXISTING"
        for name in $PRE_EXISTING; do
            docker inspect --format "{{.Name}} {{.State.Status}}" "$name" 2>/dev/null \
                || fail "pre-existing container $name is gone"
        done
    else
        echo "none were running"
    fi
    printf '\n== elapsed %ss\n' "$(( $(date +%s) - START ))"
    if [ -n "$FAILED" ]; then
        printf 'RESULT: FAILED at %s\n' "$FAILED"
        exit 1
    fi
    printf 'RESULT: PASS\n'
}

trap cleanup EXIT

step "command line"
date -u +%Y-%m-%dT%H:%M:%SZ
echo "argv: $0 $*"
echo "cwd: $(pwd)"

step "host and versions"
uname -srm
docker --version
docker compose version
python3 -V
git --version
echo "project=$PROJECT api=$API_PORT kafka=$KAFKA_PORT replay=$REPLAY_PORT apicurio=$APICURIO_PORT"

if [ -z "$SOURCE" ]; then
    SOURCE=$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null)
fi
[ -n "$SOURCE" ] || { fail "cannot determine the repository to clone"; exit 1; }
if [ -z "$REF" ]; then
    REF=$(git -C "$SOURCE" rev-parse HEAD)
fi
echo "source=$SOURCE ref=$REF ($(git -C "$SOURCE" rev-parse --short "$REF"))"

step "clone into a temporary directory"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/livelens-fresh-XXXXXX")
LIVELENS_LOCAL_ROOT="$WORK/state"
export LIVELENS_LOCAL_ROOT
LOCAL_ROOT="$WORK/state"
PRE_EXISTING=$(docker ps --format '{{.Names}}' | grep -v "^fresh-" | tr '\n' ' ')
git clone --quiet "$SOURCE" "$WORK/clone" || { fail "git clone"; exit 1; }
cd "$WORK/clone" || { fail "cd into clone"; exit 1; }
git checkout --quiet "$REF" || { fail "git checkout $REF"; exit 1; }
if [ -n "$(git status --porcelain)" ]; then
    echo "NOTE: clone is not clean (the ref carries uncommitted files)"
fi
git log --oneline -1
echo "files: $(git ls-files | wc -l), tracked size: $(du -sh --exclude=.git . | cut -f1)"

step "virtualenv from the committed requirements (README quickstart)"
python3 -m venv .venv || { fail "python3 -m venv"; exit 1; }
.venv/bin/pip install --disable-pip-version-check --quiet -r requirements.txt \
    || { fail "pip install -r requirements.txt"; exit 1; }
.venv/bin/python -c 'import fastapi, confluent_kafka, jsonschema, uvicorn; print("imports ok")' \
    || { fail "importing the pinned dependencies"; exit 1; }

step "docker availability before starting"
docker info --format '{{.ServerVersion}} ({{.MemTotal}} bytes)' || { fail "docker daemon"; exit 1; }

step "start the isolated stack (LIVELENS_SOURCE=none)"
LOG="$WORK/supervisor.log"
.venv/bin/python scripts/local_up.py --no-dashboard >"$LOG" 2>&1 &   # stack only; the one-command dashboard check is its own evidence
SUPERVISOR_PID=$!
echo "supervisor pid=$SUPERVISOR_PID log=$LOG"

READY=0
for _ in $(seq 1 90); do
    if .venv/bin/python scripts/local_up.py --status >/dev/null 2>&1; then READY=1; break; fi
    if ! kill -0 "$SUPERVISOR_PID" 2>/dev/null; then
        echo "--- supervisor log"; cat "$LOG"
        fail "supervisor exited before reaching state: running"
        exit 1
    fi
    sleep 2
done
if [ "$READY" -ne 1 ]; then
    echo "--- supervisor log"; cat "$LOG"
    fail "supervisor did not report running and reachable within 180 s"
    exit 1
fi

step "supervisor status"
.venv/bin/python scripts/local_up.py --status || true

step "/health from the fresh clone"
HEALTH=""
for _ in $(seq 1 60); do
    HEALTH=$(curl -fsS "http://127.0.0.1:$API_PORT/health" 2>/dev/null) && break
    sleep 2
done
if [ -z "$HEALTH" ]; then
    echo "--- supervisor log"; cat "$LOG"
    fail "/health never answered on 127.0.0.1:$API_PORT"
    exit 1
fi
echo "$HEALTH"
if ! .venv/bin/python - "$HEALTH" <<'PY'
import json, sys
body = json.loads(sys.argv[1])
print("parsed keys:", sorted(body))
assert body.get("overall_status") in {"ok", "degraded"}, body
PY
then
    fail "/health did not report the expected status (degraded is correct with no source)"
    exit 1
fi

step "supervisor log after start"
tail -20 "$LOG"

step "no stack state written into the fresh checkout"
DIRTY=$(git status --porcelain)
if [ -n "$DIRTY" ]; then
    echo "$DIRTY"
    fail "the run wrote files into the fresh checkout"
    exit 1
fi
echo "checkout clean"
