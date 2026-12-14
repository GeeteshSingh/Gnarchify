# Frontend foundation

Run `npm ci` and `npm run dev` from this directory. Everything binds to loopback.
Ports are configurable and fail loudly on an invalid value:

| Variable | Default | Meaning |
|---|---|---|
| `LIVELENS_FRONTEND_PORT` | 5173 | Vite dev server, `strictPort` |
| `LIVELENS_API_PORT` | 8000 | Phase B API behind `/api` |
| `LIVELENS_REPLAY_PORT` | 8001 | DEMO_REPLAY artifact server behind `/demo.json`, `/manifest.json`, `/pipeline_run.json` |

The Vite development server proxies `/api` to the Phase B API; see that backend's
`docs/PHASE_B_RUN.md`. Start the API with an existing SQLite projection. The
browser reads `/health`, `/metrics/windows` and `/provenance` through that same-origin proxy.
Inspector and Alerts additionally read `/classification`, `/metrics/anomalies`
and `/sources/usgs` on demand. Their responses use the same bounded reader.
The production bundle requires an equivalent same-origin `/api` proxy.

`src/replay.ts` reads the three DEMO_REPLAY artifacts with a 1 MiB per-file
streaming cap, verifies the manifest/demo/pipeline-run SHA-256 links in the
browser, and refuses to render on any mismatch. It shows the recorded time and
the API's recording-anchored freshness wording, never a viewer-clock age; hashes
are presented as integrity links, not source authentication.

`src/projection.ts` validates the experimental Phase B projection responses.
The API's mode is operator-configured, not verified from records; replay and
source process liveness remain unknown. Component probes are not delivery
guarantees. Classification is an instantaneous uncalibrated sample; anomaly
flags are not persisted alerts. A failed
refresh marks the last successful response stale. A separate opt-in fixture
view uses the provisional model in `src/data.ts` and is visibly labelled.

Both light and dark themes ship and are verified at 1440 and 390; the toggle lives in the
top bar on every screen.

## Static build

`npm run build` emits `dist/`. The public experience (landing, playground, recorded
replay) is static; the workspace screens require the local runtime. The build is
hostable at a subpath: `VITE_BASE=/livelens/ npm run build` (or `LIVELENS_BASE`), with
`/`, `./` or a path that starts and ends with `/`. Exact commands and the runtime
requirement are in `docs/STATIC_DEPLOY.md`.
