# V2 deploy readiness — documented, not executed

**Status: not executed.** No branch merge, no tag, no push to any host and no production deploy was
performed for Phase 2D. The Captain's brief asks for the deploy path to be *documented with
rollback anchors and exact commands*; everything below is that documentation. The only steps that
were actually rehearsed in Phase 2D are the build, the static serving of `frontend/dist`, the local
API and the harness runs that consume them.

## What V2 changes about deployment

- The frontend is still a **static Vite bundle** (`frontend/dist`). Routes are hash-based, so the
  static host needs no SPA rewrite rules.
- The V1 shell (`frontend/src/workspace-app.tsx`) is **lazy-loaded**; the landing, lab, onboarding and
  workspace are in the main bundle (Flume identity).
- No new runtime service, database migration, environment variable, dependency, or API endpoint is
  required by V2 compared with V1. The API contract is unchanged; V2 reads the same read-only FastAPI
  service (`livelens.api:app`).
- The product still runs with no LLM, no API key, no telemetry and no paid service.

## Exit criteria before any `v2` deploy (run on the merged `v2` tree)

```bash
cd frontend
npm ci
npm test                                  # 224/224 expected on this branch
npx tsc --noEmit
npm run build
node scripts/phase2a-harness.mjs          # 81 checks
node scripts/phase2b-harness.mjs          # 110 checks
node scripts/phase2c-harness.mjs          # 39 checks
node scripts/phase2d-harness.mjs          # 2D integration gate
bash scripts/gate-release.sh              # V1 harnesses kept green (8 harnesses)
```

Each harness is self-contained: it starts its own API/static/proxy servers on loopback ports
(8137–8139, 8501–8502, CDP 9640) and writes its renders under `renders/`. The machine needs a
seeded local database (`frontend/scripts/workspace_seed.py`) and a Chrome/Chromium binary, same as
Phases 2A–2C. Evidence for the tree that passed: `evidence/v2_phase2d_2026-12-29.md`.

## Deploy path (performed by the founder after merge approval)

1. **Merge PR #68** (base `v2`) — founder-only action; Phase 2D does not merge.
2. **Tag the release candidate** on the merged `v2` head:
   ```bash
   git fetch origin v2 && git checkout v2 && git pull --ff-only
   git tag -a v2.0.0-rc.1 -m "LiveLens V2 release candidate: Flume UI, Lab, Workspace"
   git push origin v2.0.0-rc.1
   ```
3. **Build the static bundle** from that tag:
   ```bash
   git checkout v2.0.0-rc.1
   cd frontend && npm ci && npm run build     # emits frontend/dist
   ```
4. **Serve the bundle** from any static host, for example loopback-only:
   ```bash
   python3 -m http.server 8460 --directory frontend/dist --bind 127.0.0.1
   ```
   (Do not use the Vite dev server in this repo — `npm run dev` hits the inotify limit on the build
   host.)
5. **Run the API** beside it (same variables as V1 `docs/LOCAL_RUN_CONTRACT.md`):
   ```bash
   PYTHONPATH=src python -m uvicorn livelens.api:app --host 127.0.0.1 --port 8137
   ```
   with `LIVELENS_DB`, `LIVELENS_SOURCES_DB`, `LIVELENS_V3_EVIDENCE` and `LIVELENS_DATA_MODE=live` on
   the environment of that process. The static bundle talks to the API on the origin the operator
   configures; a reverse proxy that forwards `/api/` to the API and serves `frontend/dist` for the
   rest is the documented production shape.
6. **Smoke check after deploy**: `/#` (landing renders, no console errors), `/#lab` (canvas or
   canvas-2d fallback), `/#ws` (readings present, no local-setup screen), `/#ws?view=quarantine`
   (rows or the honest empty state), and `/#replay` (recorded run, zero `/api` calls). All six are
   covered by `phase2d-harness.mjs`.

## Rollback anchors

| Anchor | Commit / tag | Meaning |
|---|---|---|
| V1 production | tag `v1.0.0-rc.1` (`6e44d3c`) on `main` | The released V1 preview. Untouched by this branch. |
| V2 before Phase 2D | `991bd7a` | Phase 2C head: Flume landing, lab, workspace; no fold, V1 hashes unchanged. |
| V2 before Phase 2C | `7cfbe04` | Phase 2B head. |
| V2 before Phase 2B | `27c1a7d` | Phase 2A head. |
| Flume art direction baseline | `191b43c` | Artboards baseline for the visual comparison in `renders/v2-artboards/png/`. |

Rollback commands, in order of blast radius:

```bash
# Roll back the deploy to the previous V2 head (no history rewrite):
git checkout 991bd7a && cd frontend && npm ci && npm run build
# restart the static host against the rebuilt frontend/dist

# Roll back the whole V2 line to V1 production (only if the founder requests it):
git checkout v1.0.0-rc.1 && cd frontend && npm ci && npm run build
# restart the static host and API against the V1 tree

# Withdraw the release-candidate tag:
git push origin :refs/tags/v2.0.0-rc.1 && git tag -d v2.0.0-rc.1
```

Because the frontend is a static bundle with hash routes, the rollback requires no data migration
and no API change: the API contract is identical between V1 and V2.

## Data and state on rollback

- The API's Silver/Gold SQLite store and Bronze Kafka topic are written by the V1 ingestion path
  unchanged in this branch. Rolling back the frontend leaves the data as it was.
- The V1 hash fold (`home`, `overview`, `sources`, `quarantine`, `alerts`) is a client-side
  `history.replaceState` rewrite; on rollback those hashes are V1 screens again, and no server state
  recorded the fold. Bookmarks remain valid in both directions because the V1 hashes still exist.

## Not covered here

- No hosted, cloud, or container deploy was configured or executed. The `docker-compose` files in
  the repo are V1's local stack and are unchanged by this branch.
- No DNS, TLS, CDN, or cache configuration exists in the repo; those are the founder's host
  decisions.
