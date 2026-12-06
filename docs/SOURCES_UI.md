# Data Sources workspace

The Source Inspector screen now opens with a **Data sources** workspace. Source management is
separate from the arrival-observation panels below it; adding or starting a source never changes
what the classifier reports.

## Controls and their contract calls

| Control | Request | UI result |
|---|---|---|
| Add source (Wikimedia SSE `wikimedia.recentchange`, USGS polling `usgs.earthquake.summary`, CSV upload `upload.csv`) | `POST /sources` with `{kind, config, enabled}` | Source list refreshes from the server |
| CSV upload | `POST /uploads/csv` (multipart, progress from `xhr.upload`) | Rejects wrong type / empty / over 5 MiB before sending |
| Validate | `POST /sources/{id}/validate` | Shows the server verdict and its detail, including failure text |
| Preview | `POST /sources/{id}/preview` | Up to 5 real records in a table |
| Connect | `POST /sources/{id}/start` (the contract exposes no separate connect route) | Idle → running only after the server confirms |
| Start / Pause / Resume | `POST /sources/{id}/{start,pause,resume}` | Row shows "Connecting…" while pending, then the server state |
| Disconnect | `POST /sources/{id}/disconnect` | Server state, normally inactive |
| Edit | `PATCH /sources/{id}` with `config` | Endpoint, User-Agent (Wikimedia) and poll interval (USGS) |
| Remove configuration | `DELETE /sources/{id}?purge_data=false` | Confirmation; ingested data kept unless the opt-in checkbox is set |
| Refresh | `GET /sources` | Authoritative list (also polled every 15 s while no request is in flight) |

States are rendered as a word, a semantic tone and the server's reason: inactive (unknown tone),
connecting (degraded), running (healthy), paused (unknown), failed (failed), unknown (unknown).
The contract has no generic-URL kind, so none is offered: adding one is an ADR-level change.
The workspace never claims running from a local guess; after every action it re-reads `GET /sources`
and keeps the last server state if the refresh fails. A request guard plus disabled controls make a
double click issue one request.

Errors map to bounded copy: unreachable backend, permission refusal (401/403), validation refusal
(400/409/422) and an endpoint the backend does not expose (404/405). Each has a Retry path.
Removing configuration is visually distinct from deleting data: the confirmation dialog says what
stays, the delete checkbox is unchecked by default, and the confirm label changes only when it is
checked.

## Verification

`frontend/scripts/sources-harness.mjs` drives a real browser against the real FastAPI control plane
(and against `frontend/scripts/sources_contract_server.py`, a reference server mirroring the same
contract used for the permission branch the real API does not expose) and asserts the
rendered `data-state` equals the server's state at each step. `sources-a11y.mjs` runs axe 4.11.1 and
a painted-text contrast probe in both themes at 1440x900 and 390x844. Evidence:
`evidence/sources_ui_harness_2026-12-07.log`, `evidence/sources_ui_a11y_2026-12-07.json`,
`evidence/sources-ui/*.png`.
