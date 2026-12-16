# GNAR-72 — Release closeout: tag v1.0.0, README, STATUS, V2 backlog

Date: 2026-12-16. Branch: `GNAR-72-release-closeout` (off `main` `976603b`, PR into `main`). No product
code changes, no new dependency, $0, no deploy.

## Outcome

- Annotated tag **`v1.0.0`** created on the deployed commit and pushed.
- `README.md` rewritten for a stranger: what LiveLens is, the live URL, each public route, why the
  workspace is local-only with the exact commands, the release-gate story, measured limits, and the
  repository map. Status line carries the tag and SHA.
- `STATUS.md` records the release tag, SHA, production deployment, rollback deployments, current
  limitations in one list, and the pause-pending-feedback sentence.
- `docs/BACKLOG.md` gains seven V2 items (V2-01..V2-07) with what/why/evidence/size.

## Tag and deployment verification

- **Tag name:** `v1.0.0` (annotated).
- **Tag target (verified on remote):** `git ls-remote --tags origin` →
  `refs/tags/v1.0.0^{}` = `976603b20b296d80af9fbe1b8baffba0ea8b8e56`.
  Prereleases `v1.0.0-rc` (`650e355e…` → `ab36a3a6…`) and `v1.0.0-rc.1` (`f9fbe134…` → `6e44d3c3…`)
  are unchanged.
- **Release SHA:** `976603b20b296d80af9fbe1b8baffba0ea8b8e56`.
- **Deployment id (read from wrangler):** `27984620-c0da-4437-84bb-76f8005a23e2`, created
  2026-12-16, Cloudflare Pages project `livelens`. Source: wrangler's own deployment log
  `~/.wrangler/logs/wrangler-2026-12-16_10-48-35_038.log`, which records
  `Attempting to fetch status for deployment with id "27984620-c0da-4437-84bb-76f8005a23e2"` and
  `Deployment complete! … https://27984620.livelens.pages.dev`. `wrangler pages deployment list`
  itself needs a `CLOUDFLARE_API_TOKEN` that is not present in this non-interactive shell; the deploy
  log is the wrangler-produced record of the same deployment.
- **Rollback deployments still addressable:**
  - `79ec2cf1-dab7-4d40-9de8-26f4c684e4c6` serving `24ccf83` (`24ccf832e0cbb51474c2ddc71f31cf13fc2a4ae8`);
  - `0cd88108-ca91-4936-a988-a3f264075fb8` serving `e24851e` (`e24851eed3cf9994ec47b42d8620aadc18e784c4`).
  Both ids appear with full strings in the wrangler logs under `~/.wrangler/logs/`.
- **Live check:** `curl -s -o /dev/null -w '%{http_code}' https://livelens.pages.dev/` → `200`.

## Backlog rows added (docs/BACKLOG.md → "V2 backlog: outstanding limitations after v1.0.0")

| ID | Item | Size |
|---|---|---|
| V2-01 | Pipeline consumer throughput (~38–39 ev/s): per-message synchronous offset commit, `synchronous=FULL` fsync, per-row schema re-validation | L |
| V2-02 | API `RequestBudget` (120 burst / 2 req/s / 8 in flight) policy decision | M |
| V2-03 | `/health/snapshot` synchronous broker probe (read p95 ~440–860 ms) | M |
| V2-04 | Workspace-entry focus drops to `<body>` after the topbar swap | S |
| V2-05 | Secret scan `--log-opts=--all` reddens every PR/main; scope to the ref under test | S |
| V2-06 | Unscored anomaly windows; AC-V1-10 frozen-not-met | M |
| V2-07 | SEO 82→100 fixed; remaining metadata gap `og:image:alt` / `twitter:image:alt` | S |

## Verification run

- `git ls-remote --tags origin` (above).
- `curl` against https://livelens.pages.dev → 200.
- Docs-only change; `npm run gate:release` covers runtime behaviour and is exercised in CI. No product
  code touched.

## Limitations / notes

- `wrangler pages deployment list` was not runnable without an API token in this shell; the deployment
  id was read from wrangler's own deploy log on this machine instead.
- Not merged and not deployed: the Captain merges; production is already on this commit.
