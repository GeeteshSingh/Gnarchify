# Local run contract (orchestration)

One command, isolated by project name:

```sh
python3 -m venv ~/.capy/work/venvs/livelens-b
~/.capy/work/venvs/livelens-b/bin/pip install -r requirements.txt

LIVELENS_PROJECT=myrun \
LIVELENS_API_PORT=8000 \
LIVELENS_KAFKA_PORT=9192 \
LIVELENS_SOURCE=none \
~/.capy/work/venvs/livelens-b/bin/python scripts/local_up.py
```

That single command brings up the broker, the consumer, the read-only API **and the dashboard**: the
supervisor starts `frontend/node_modules/.bin/vite` as one more child, waits for the dashboard port to
answer, prints its URL, and stops it with everything else. On a checkout without `frontend/node_modules`
it runs `npm ci` first (logged to `logs/npm-ci.log`). Pass `--no-dashboard` (or `LIVELENS_DASHBOARD=off`)
for a headless run, which is what CI and the fresh-clone check use.

The supervisor runs every child with its own interpreter, so it must be started with the virtualenv
python that has `requirements.txt` installed; otherwise it refuses to start and names the missing
modules.

Stop with Ctrl-C (children and the broker stop; pass `--keep-broker` to leave Kafka running),
inspect with `--status`, remove with `--down`. `scripts/local_up.py --help` lists the flags.

| Flag | Effect |
|---|---|
| *(none)* | start broker, consumer, optional source, API and the dashboard; run until Ctrl-C |
| `--no-dashboard` | headless: broker, consumer, optional source and API only (no node toolchain needed) |
| `--keep-broker` | leave Kafka running when the supervisor exits |
| `--status` | print recorded state plus live API/Kafka/dashboard probes; exit 0 only when every component the run was configured with is reachable |
| `--down` | stop recorded child PIDs and `docker compose down`; volumes are preserved |
| `--remove-volumes` | with `--down`, also delete this project's Kafka volume |

## A dashboard failure is never silent

Field defect GEE-40 (GNAR-15 round 5): a run whose dashboard child died kept going headless,
printed no dashboard address, and left nothing in the state file that named the problem, so the
reporter could not tell a broken frontend from a frontend that was switched off on purpose. The
supervisor now states the dashboard in three places, always:

- the startup banner prints the run contract from `livelens.local_run.describe()`, including
  `dashboard_url`, then one line — `dashboard: http://127.0.0.1:5173 (supervised child of this
  command)` or `dashboard: disabled by configuration; the API alone is being started`;
- `runtime.json` always carries `dashboard_url` (a URL, or `null` when the run has no dashboard)
  and `components.dashboard` carries `state` (`healthy`/`failed`/`disabled`) with a `reason`;
- `--status` probes the address the run recorded, not the flags you happen to pass it, and exits
  non-zero when a configured dashboard is not answering, naming what it saw
  (`no HTTP answer on http://127.0.0.1:5173/ ([Errno 111] Connection refused)`).

When the child exits before the port answers, or the port is still silent after 90 s, the command
prints the last 20 lines of `logs/dashboard.log`, then `FAILED: …`, then exits `1` — it never keeps
running as a headless stack by accident. A failing `npm ci` prints `logs/npm-ci.log` and stops the
run the same way, and any supervised child that dies later prints its own log tail. Evidence:
`evidence/dashboard_failure_loud_2026-12-07.log` and
`evidence/dashboard_disabled_state_2026-12-07.log`.

## Environment variables

Every variable is optional except `LIVELENS_USER_AGENT` when `LIVELENS_SOURCE=wikimedia`.

| Variable | Default | Meaning |
|---|---|---|
| `LIVELENS_PROJECT` | `livelens-local` | Compose project, container and volume prefix. `^[a-z0-9][a-z0-9_-]{0,30}$`. Two runs with different names share nothing. |
| `LIVELENS_LOCAL_ROOT` | `~/.capy/work/livelens-local/<project>` | SQLite state, `runtime.json` and `logs/`. Created `0700`; must be an absolute dedicated directory. |
| `LIVELENS_API_PORT` | `8000` | FastAPI read-only API (loopback only). |
| `LIVELENS_KAFKA_PORT` | `9092` | Host port for the broker; also the advertised listener port, so clients must use the same value. |
| `LIVELENS_REPLAY_PORT` | `8001` | Verified static replay origin; the supervisor starts it as a supervised child. |
| `LIVELENS_REPLAY_ARTIFACTS` | `evidence/demo_replay_usgs_verified_2026-12-06` | Directory holding exactly `demo.json`, `manifest.json` and `pipeline_run.json`. When it is absent or incomplete the supervisor still starts the origin, which answers 404, and the dashboard shows the distinct "Artifacts not published" state. |
| `LIVELENS_APICURIO_PORT` | `8081` | Schema registry port if started with the `registry` profile. |
| `LIVELENS_FRONTEND_PORT` | `5173` | Dashboard (Vite dev server) port, loopback only; must differ from the four above. |
| `LIVELENS_DASHBOARD` | `on` | `on` starts the dashboard as a supervised child, `off` is the same as `--no-dashboard`. |
| `LIVELENS_BOOTSTRAP` | `127.0.0.1:<kafka port>` | Must be loopback and must agree with `LIVELENS_KAFKA_PORT`. |
| `LIVELENS_TOPIC` | `livelens.bronze.raw.v1` | Bronze topic. |
| `LIVELENS_SOURCE` | `none` | `none`, `wikimedia` (long-running SSE) or `usgs` (one poll, then reported `completed`). |
| `LIVELENS_USER_AGENT` | none | Required for `wikimedia`. Single line, ≤256 chars. Never written to status or logs by the supervisor. |
| `LIVELENS_DATA_MODE` | `unspecified` | `live` or `unspecified`; passed to the API's provenance endpoint as an operator assertion only. |

## CSV state and health signals

`csv-ingest` resolves its state database to `LIVELENS_CSV_STATE_DB` when set, otherwise
`LIVELENS_LOCAL_ROOT/csv-state.sqlite3`, and its spool to `LIVELENS_LOCAL_ROOT/csv-spool`. Relative
paths, paths inside the working directory and paths inside a git work tree are refused before
anything is written, so a default run leaves no CSV bytes in the checkout. Directories are `0700`;
the spool file and state database are `0600`.

Classification overrides work out of the box: the supervisor exports
`LIVELENS_OVERRIDE_DB=<state root>/overrides.sqlite3`, so `POST /classification/override` and
`GET /classification/override` are available without extra configuration. The store is created `0600`
inside the project's `0700` state directory on first write, is append-only at the storage layer and is
bounded; the contract is `docs/OVERRIDE_CONTRACT.md`. Unsetting the variable in a hand-started API
makes both endpoints answer 503 instead of silently reporting no override.

`/health` reports a `consumer` component from counters the consumer writes into the projection
database: `last_heartbeat_at` on every poll, `last_message_at` on every consumed and committed
message, and `consecutive_retriable_errors` for retriable broker errors. `overall_status` becomes
`degraded` once consecutive retriable errors reach 5 or the heartbeat is older than 30 seconds, so a
consumer that died or is looping on errors cannot read `ok`. Statuses are `quiet`, `progressing`,
`retrying`, `degraded` and `unknown`; an absent counter row is `unknown`, not healthy. A quiet
consumer with a fresh heartbeat is **not** evidence that records are arriving, and transport
failures are reported by the API's broker probe rather than by message errors.

## What the supervisor guarantees, and what it does not

- Ports are checked free before anything starts; a collision exits 2 and starts nothing.
- Containers, volumes and the compose project are namespaced by `LIVELENS_PROJECT`; existing
  `livelens` or other projects are never stopped, renamed or removed.
- `--down` preserves the Kafka volume unless `--remove-volumes` is passed explicitly.
- A component that exits unexpectedly marks the run `failed`, records the exit code, stops the
  other children and (if the supervisor started it) stops the broker. It exits non-zero.
- `runtime.json` (mode `0600`) records component states, PIDs, ports and a truncated last error.
  It contains no User-Agent, no row data and no secrets (`secrets_included: false`).
- Startup is not atomic: a crash between `compose up` and the API becoming ready can leave the
  broker running. `--down` is the recovery path.
- This is a single-host developer supervisor. It is not a service manager, does not restart
  crashed components, gives no delivery guarantee and sets `LIVELENS_DATA_MODE=live` only when
  the operator sets it.

## Frontend wiring

| Path | Target |
|---|---|
| `/api/*` | `http://127.0.0.1:$LIVELENS_API_PORT` (strip `/api`) |
| `/demo.json`, `/manifest.json`, `/pipeline_run.json` | `http://127.0.0.1:$LIVELENS_REPLAY_PORT` |

The supervisor starts `scripts/serve_demo_replay.py` against the configured artifact directory
(default: the committed `evidence/demo_replay_usgs_verified_2026-12-06`) and probes
`/manifest.json` before it reports the run ready. Historical Replay therefore works from the
documented one-command startup with no extra step; the artifacts are verified bytes committed to
the repository, not a live capture. If `LIVELENS_REPLAY_ARTIFACTS` names a directory that is
missing or incomplete, the origin still answers (404 for every artifact) and the dashboard renders
"Artifacts not published" with the command to regenerate them; it never reports a hash failure for
an absence. A user who deletes those bytes can regenerate them with
`PYTHONPATH=src python3 scripts/export_demo_replay.py --output <dir>` (needs a broker and public
USGS access) or restore them from git. Both ports are configurable, so a frontend must not hardcode
8000/8001.

The three replay failure states are rendered from the condition that produced them: an unreachable
origin (`Artifact server unavailable`), a reachable origin with no published artifacts (`Artifacts
not published`), and served artifacts whose SHA-256 links or metadata do not match (`Integrity
verification failed`). Integrity verification is never relaxed; a mismatch shows no replay data.
