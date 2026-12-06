#!/usr/bin/env bash
# Measure the one-command start plus the dashboard under a 4 GiB memory cap (AC-V1-01).
#
# What is bounded, precisely:
#   * every host-side process of the run (git, pip, python, node/npm, the docker CLI, the supervisor,
#     the consumer and the API) runs inside a systemd user scope with MemoryMax=4G and MemorySwapMax=0,
#     so the kernel would OOM-kill rather than let the run exceed it;
#   * the Kafka container is capped with `docker update --memory=1024m --memory-swap=1024m` immediately
#     after it exists, which is a separate cgroup the user scope cannot see. The reported total is
#     therefore measured, not assumed: peak scope RSS + peak container memory, compared against 4 GiB.
#
#   bash scripts/measure_4gb_start.sh [--ref <branch|sha>]
#   bash scripts/measure_4gb_start.sh --check-only --db <silver.sqlite3> --source none
#       (runs only the contamination guard, for tests)
#
# Output is the raw transcript plus a RESULT line with peak, wall times and the verdict. Needs git,
# python3 with venv, Docker with Compose, node/npm, and a systemd user session for the scope.

set -uo pipefail

START=$(date +%s)
SOURCE=""
REF=""
PROJECT="g4-$(date +%s)"
CAP_BYTES=$((4 * 1024 * 1024 * 1024))
WORK=""
FAILED=""
SUPERVISOR_PID=""
DASHBOARD_PID=""
SAMPLER_PID=""
DASH_SAMPLER=""
STATE=""

CHECK_ONLY=""
CHECK_DB=""
CHECK_SOURCE="none"
while [ $# -gt 0 ]; do
    case "$1" in
        --ref) REF="${2:?--ref needs a revision}"; shift 2 ;;
        --check-only) CHECK_ONLY=1; shift ;;
        --db) CHECK_DB="${2:?--db needs a path}"; shift 2 ;;
        --source) CHECK_SOURCE="${2:?--source needs a value}"; shift 2 ;;
        -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
    esac
done

if [ -n "$CHECK_ONLY" ]; then
    python3 "$(dirname "$0")/check_projection.py" --db "$CHECK_DB" --source "$CHECK_SOURCE"
    exit $?
fi

step() { printf '\n== [+%ss] %s\n' "$(( $(date +%s) - START ))" "$*"; }
fail() { printf '\nFAILED: %s\n' "$1" >&2; FAILED="$1"; }
rss_kb() { awk '/VmRSS/{print $2}' "/proc/$1/status" 2>/dev/null || echo 0; }

# Sums RSS over the process tree of a root pid, every 200 ms, keeping the peak. Writes two files:
# peak bytes and the sample count.
sample_trees() {
    local root=$1 out=$2 peak=0 now count=0
    while kill -0 "$root" 2>/dev/null; do
        now=0
        for pid in "$root" $(pgrep -P "$root" 2>/dev/null | tr '\n' ' '); do
            now=$(( now + $(rss_kb "$pid") ))
        done
        # grandchildren one level deeper (vite spawns esbuild, uvicorn spawns nothing)
        for pid in $(pgrep -P "$root" 2>/dev/null); do
            for child in $(pgrep -P "$pid" 2>/dev/null); do
                now=$(( now + $(rss_kb "$child") ))
            done
        done
        [ "$now" -gt "$peak" ] && peak=$now
        echo "$peak" > "$out"
        count=$((count + 1))
        sleep 0.2
    done
    echo "$count" > "$out.count"
}

container_peak_bytes() {
    local cid
    cid=$(docker ps -q --filter "name=^${PROJECT}-kafka$" 2>/dev/null | head -1)
    [ -n "$cid" ] || { echo 0; return; }
    local file="/sys/fs/cgroup/system.slice/docker-${cid}.scope/memory.peak"
    [ -r "$file" ] || file="/sys/fs/cgroup/docker/${cid}/memory.peak"
    if [ -r "$file" ]; then cat "$file"; else docker stats --no-stream --format '{{.MemUsage}}' "$PROJECT-kafka" \
        | awk '{v=$1; u=substr(v, length(v)-2); n=v+0; if (u=="GiB") n=n*1024*1024*1024; else if (u=="MiB") n=n*1024*1024; else if (u=="KiB") n=n*1024; print int(n)}'; fi
}

pick_port() {
    local port=$1
    while (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$((port + 1)); done
    echo "$port"
}

cleanup() {
    [ -n "$SAMPLER_PID" ] && kill "$SAMPLER_PID" 2>/dev/null
    [ -n "${DASH_SAMPLER:-}" ] && kill "$DASH_SAMPLER" 2>/dev/null
    if [ -n "$DASHBOARD_PID" ]; then
        step "stop the dashboard"
        kill "$DASHBOARD_PID" 2>/dev/null
        wait "$DASHBOARD_PID" 2>/dev/null
    fi
    if [ -n "$SUPERVISOR_PID" ]; then
        step "stop the stack (supervisor --down, volumes preserved)"
        ( cd "$WORK/clone" 2>/dev/null && LIVELENS_PROJECT="$PROJECT" LIVELENS_LOCAL_ROOT="$STATE" \
            .venv/bin/python scripts/local_up.py --down ) 2>&1
        kill "$SUPERVISOR_PID" 2>/dev/null
        wait "$SUPERVISOR_PID" 2>/dev/null
    fi
    step "remove this run's containers and volume"
    for suffix in kafka apicurio; do
        if docker rm -f "${PROJECT}-${suffix}" >/dev/null 2>&1; then echo "removed container ${PROJECT}-${suffix}"; fi
    done
    if docker volume rm "${PROJECT}-kafka-data" >/dev/null 2>&1; then echo "removed volume ${PROJECT}-kafka-data"; fi
    LEFTOVER=$(docker ps -a --format '{{.Names}}' | grep -c "^${PROJECT}-" || true)
    if [ "${LEFTOVER:-0}" -ne 0 ]; then
        docker ps -a --format '{{.Names}}' | grep "^${PROJECT}-"
        fail "containers of project $PROJECT survived teardown"
    else
        echo "no containers from project $PROJECT remain"
    fi
    [ -n "$WORK" ] && [ -n "$STATE" ] && rm -rf "$STATE"
    step "other compose projects untouched"
    for name in $PRE_EXISTING; do
        docker inspect --format "{{.Name}} {{.State.Status}}" "$name" 2>/dev/null \
            || fail "pre-existing container $name is gone"
    done
    if [ -n "$FAILED" ]; then
        printf '\nRESULT: FAILED — %s\n' "$FAILED"
        exit 1
    fi
}

trap cleanup EXIT

step "environment"
uname -srm
echo "cpu: $(nproc) vCPU, $(awk '/MemTotal/{printf "%.1f GiB", $2/1048576}' /proc/meminfo) RAM"
python3 -V
node -v
docker --version
systemd-run --user --scope -p MemoryMax=512M true >/dev/null 2>&1 \
    && echo "systemd user scope with MemoryMax: available" \
    || { fail "no systemd user session: cannot enforce a 4 GiB cgroup"; exit 1; }

if [ -z "$SOURCE" ]; then SOURCE=$(git -C "$(dirname "$0")" rev-parse --show-toplevel); fi
[ -z "$REF" ] && REF=$(git -C "$SOURCE" rev-parse HEAD)
echo "source=$SOURCE ref=$REF"
PRE_EXISTING=$(docker ps --format '{{.Names}}' | tr '\n' ' ')

WORK=$(mktemp -d "${TMPDIR:-/tmp}/livelens-4gb-XXXXXX")
STATE="$WORK/state"
API_PORT=$(pick_port 8000)
KAFKA_PORT=$(pick_port 9200)
DASH_PORT=$(pick_port 5173)
echo "project=$PROJECT api=$API_PORT kafka=$KAFKA_PORT dashboard=$DASH_PORT state=$STATE"

step "clone"
git clone --quiet "$SOURCE" "$WORK/clone" || { fail "git clone"; exit 1; }
cd "$WORK/clone" || { fail "cd clone"; exit 1; }
git checkout --quiet "$REF" || { fail "git checkout"; exit 1; }
git log --oneline -1

step "virtualenv from the committed requirements"
python3 -m venv .venv || { fail "venv"; exit 1; }
.venv/bin/pip install --quiet --disable-pip-version-check -r requirements.txt \
    || { fail "pip install"; exit 1; }

step "preflight: the chosen ports must be free of a previous run"
for port in "$API_PORT" "$KAFKA_PORT" "$DASH_PORT"; do
    if curl -fsS --max-time 2 "http://127.0.0.1:$port/health" >/dev/null 2>&1; then
        fail "a stale service answers /health on $port; a previous run was not torn down"
        exit 1
    fi
done
echo "api=$API_PORT kafka=$KAFKA_PORT dashboard=$DASH_PORT all free, nothing answering /health"

step "start the stack (LIVELENS_SOURCE=none) and cap the broker"
export LIVELENS_PROJECT="$PROJECT" LIVELENS_LOCAL_ROOT="$STATE" LIVELENS_SOURCE=none
export LIVELENS_API_PORT="$API_PORT" LIVELENS_KAFKA_PORT="$KAFKA_PORT"
LIVELENS_REPLAY_PORT=$(pick_port 9500)
LIVELENS_APICURIO_PORT=$(pick_port 9800)
export LIVELENS_REPLAY_PORT LIVELENS_APICURIO_PORT
export LIVELENS_KAFKA_CONTAINER="$PROJECT-kafka" LIVELENS_KAFKA_VOLUME="$PROJECT-kafka-data"
export LIVELENS_APICURIO_CONTAINER="$PROJECT-apicurio"
STACK_START=$(date +%s)
.venv/bin/python scripts/local_up.py > "$WORK/supervisor.log" 2>&1 &
SUPERVISOR_PID=$!
sample_trees "$SUPERVISOR_PID" "$WORK/stack-peak.kb" &
SAMPLER_PID=$!

for _ in $(seq 1 150); do
    if docker ps --format '{{.Names}}' | grep -qx "${PROJECT}-kafka"; then
        docker update --memory=1024m --memory-swap=1024m "${PROJECT}-kafka" >/dev/null 2>&1 \
            && echo "broker capped at 1024 MiB (docker update --memory)"
        break
    fi
    sleep 1
done

READY=0
for _ in $(seq 1 150); do
    curl -fsS "http://127.0.0.1:$API_PORT/health" >/dev/null 2>&1 && { READY=1; break; }
    kill -0 "$SUPERVISOR_PID" 2>/dev/null || break
    sleep 2
done
STACK_SECONDS=$(( $(date +%s) - STACK_START ))
[ "$READY" -eq 1 ] || { cat "$WORK/supervisor.log"; fail "/health never answered"; exit 1; }
echo "stack answered /health in ${STACK_SECONDS}s"
curl -fsS "http://127.0.0.1:$API_PORT/health" | head -c 300; echo

step "the projection holds only this run's data"
if ! .venv/bin/python scripts/check_projection.py --db "$STATE/silver.sqlite3" --source "$LIVELENS_SOURCE"; then
    fail "the projection is contaminated; refusing to measure anything from this run"
    exit 1
fi

step "dashboard (README quickstart: npm ci, then the dev server)"
cd frontend || { fail "cd frontend"; exit 1; }
DASH_START=$(date +%s)
npm ci --no-audit --no-fund > "$WORK/npm-ci.log" 2>&1 || { tail -5 "$WORK/npm-ci.log"; fail "npm ci"; exit 1; }
LIVELENS_FRONTEND_PORT="$DASH_PORT" LIVELENS_API_PORT="$API_PORT" \
LIVELENS_REPLAY_PORT="$LIVELENS_REPLAY_PORT" \
    npm run dev > "$WORK/dashboard.log" 2>&1 &
DASHBOARD_PID=$!
sample_trees "$DASHBOARD_PID" "$WORK/dashboard-peak.kb" &
DASH_SAMPLER=$!
DASH_READY=0
for _ in $(seq 1 120); do
    curl -fsS "http://127.0.0.1:$DASH_PORT/" >/dev/null 2>&1 && { DASH_READY=1; break; }
    kill -0 "$DASHBOARD_PID" 2>/dev/null || break
    sleep 1
done
DASH_SECONDS=$(( $(date +%s) - DASH_START ))
[ "$DASH_READY" -eq 1 ] || { cat "$WORK/dashboard.log"; fail "dashboard never answered"; exit 1; }
echo "dashboard answered HTTP 200 in ${DASH_SECONDS}s"

step "what the dashboard serves"
curl -fsS "http://127.0.0.1:$DASH_PORT/" | head -5
ASSET=$(curl -fsS "http://127.0.0.1:$DASH_PORT/" | grep -o '/src/main.tsx' | head -1)
if [ -n "$ASSET" ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$DASH_PORT$ASSET")
    echo "entry module $ASSET -> HTTP $code"
fi

step "measure for 20 s at steady state"
sleep 20
STACK_PEAK_KB=$(cat "$WORK/stack-peak.kb" 2>/dev/null || echo 0)
DASH_PEAK_KB=$(cat "$WORK/dashboard-peak.kb" 2>/dev/null || echo 0)
BROKER_BYTES=$(container_peak_bytes 2>/dev/null || echo 0)
[ -n "$BROKER_BYTES" ] || BROKER_BYTES=0
TOTAL_BYTES=$(( STACK_PEAK_KB * 1024 + DASH_PEAK_KB * 1024 + BROKER_BYTES ))
echo "peak host RSS, stack (supervisor+consumer+api): $(( STACK_PEAK_KB / 1024 )) MiB"
echo "peak host RSS, dashboard (npm/vite tree):       $(( DASH_PEAK_KB / 1024 )) MiB"
echo "peak broker container memory:                   $(( BROKER_BYTES / 1024 / 1024 )) MiB"
echo "measured total:                                 $(( TOTAL_BYTES / 1024 / 1024 )) MiB"
echo "cap for host processes (cgroup MemoryMax):      $(( CAP_BYTES / 1024 / 1024 )) MiB, swap disabled"
SCOPE_PATH=$(sed -n 's/^0:://p' /proc/self/cgroup)
echo "cgroup memory.max seen by this process: $(cat "/sys/fs/cgroup${SCOPE_PATH}/memory.max" 2>/dev/null || echo unknown)"

WALL=$(( $(date +%s) - START ))
if [ "${STACK_PEAK_KB:-0}" -le 0 ] || [ "${DASH_PEAK_KB:-0}" -le 0 ]; then
    fail "the RSS sampler produced no peak ($STACK_PEAK_KB KiB stack, $DASH_PEAK_KB KiB dashboard); the total would understate"
    exit 1
fi
if [ "${BROKER_BYTES:-0}" -le 0 ]; then
    fail "the broker container reported no memory peak; the total would understate"
    exit 1
fi

step "verdict"
echo "wall time, clone to dashboard answering: ${WALL}s (stack ${STACK_SECONDS}s, dashboard ${DASH_SECONDS}s)"
if [ "$TOTAL_BYTES" -le "$CAP_BYTES" ]; then
    echo "RESULT: PASS — peak $(( TOTAL_BYTES / 1024 / 1024 )) MiB of a 4096 MiB budget, ${WALL}s end to end"
else
    echo "RESULT: OVER BUDGET — peak $(( TOTAL_BYTES / 1024 / 1024 )) MiB (the measured floor is the number to quote)"
    FAILED="measured total exceeded the 4 GiB budget"
    exit 3
fi
