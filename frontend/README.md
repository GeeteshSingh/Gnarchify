# Frontend foundation

Run `npm ci` and `npm run dev` from this directory. The Vite development server
proxies `/api` to the Phase B API at `127.0.0.1:8000`; see that backend's
`docs/PHASE_B_RUN.md`. Start the API with an existing SQLite projection. The
browser reads `/health`, `/metrics/windows` and `/provenance` through that same-origin proxy.
Inspector and Alerts additionally read `/classification`, `/metrics/anomalies`
and `/sources/usgs` on demand. Their responses use the same bounded reader.
The production bundle requires an equivalent same-origin `/api` proxy.

`src/projection.ts` validates the experimental Phase B projection responses.
The API's mode is operator-configured, not verified from records; replay and
source process liveness remain unknown. Component probes are not delivery
guarantees. Classification is an instantaneous uncalibrated sample; anomaly
flags are not persisted alerts. A failed
refresh marks the last successful response stale. A separate opt-in fixture
view uses the provisional model in `src/data.ts` and is visibly labelled.

This is a shell, not the completed Phase D dashboard: a replay identity contract,
source-level data, alert acknowledgement and full accessibility verification
remain pending.
