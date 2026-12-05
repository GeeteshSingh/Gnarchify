# Frontend foundation

Run `npm ci` and `npm run dev` from this directory. The Vite development server
proxies `/api` to the Phase B API at `127.0.0.1:8000`; see that backend's
`docs/PHASE_B_RUN.md`. Start the API with an existing SQLite projection. The
browser reads `/health` and `/metrics/windows` through that same-origin proxy.
The production bundle requires an equivalent same-origin `/api` proxy.

`src/projection.ts` validates the experimental Phase B projection responses.
The API does not identify live versus replay or expose source health, freshness,
alerts or verdicts; the UI labels those as unknown or unavailable. A failed
refresh marks the last successful response stale. A separate opt-in fixture
view uses the provisional model in `src/data.ts` and is visibly labelled.

This is a shell, not the completed Phase D dashboard: a replay identity contract,
source-level data, alert acknowledgement and full accessibility verification
remain pending.
