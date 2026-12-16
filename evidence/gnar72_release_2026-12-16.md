# GNAR-72 release closeout evidence (2026-12-16)

Docs, tag and deployment verification for release `v1.0.0`. Commands run on
`opstree-Latitude-3410` in worktree `~/.capy/work/wt-GNAR-72` (branch `GNAR-72-release-closeout`,
off `main` `976603b`). No product code changed.

## Tag created and pushed

```
$ git rev-list -n1 v1.0.0
976603b20b296d80af9fbe1b8baffba0ea8b8e56

$ git push origin v1.0.0
To https://github.com/GeeteshSingh/Gnarchify.git
 * [new tag]         v1.0.0 -> v1.0.0

$ git ls-remote --tags origin | grep v1.0.0
bd68c7063caa5fb6feda22dffc13fe7dbb4dbdc1	refs/tags/v1.0.0
976603b20b296d80af9fbe1b8baffba0ea8b8e56	refs/tags/v1.0.0^{}
650e355e1656e28a03af3ab066b439efcae30e8c	refs/tags/v1.0.0-rc
ab36a3a6373875ff7fdb4fa422028d0b0b81c30d	refs/tags/v1.0.0-rc^{}
f9fbe1340300f185b7be2ee81e912f13fea7f6e7	refs/tags/v1.0.0-rc.1
6e44d3c336ba419ed9245df94650f473f891524e	refs/tags/v1.0.0-rc.1^{}
```

The annotated tag object is `bd68c706…`; it dereferences (`^{}`) to the deployed commit `976603b`,
which is the release target. The prereleases `v1.0.0-rc` and `v1.0.0-rc.1` are unchanged.

## Deployment id (from wrangler's own log)

`wrangler pages deployment list` needs a `CLOUDFLARE_API_TOKEN`, which is not present in this
non-interactive shell. The id is instead read from the wrangler log of the deployment command on this
machine, `~/.wrangler/logs/wrangler-2026-12-16_10-48-35_038.log`:

```
$ grep -o 'deployment with id "[0-9a-f-]*"' ~/.wrangler/logs/wrangler-2026-12-16_10-48-35_038.log
deployment with id "27984620-c0da-4437-84bb-76f8005a23e2"
✨ Deployment complete! Take a peek over at https://27984620.livelens.pages.dev
```

Rollback deployments (same source, earlier wrangler logs):

```
deployment with id "79ec2cf1-dab7-4d40-9de8-26f4c684e4c6"  -> 24ccf83 (24ccf832e0cbb51474c2ddc71f31cf13fc2a4ae8)
deployment with id "0cd88108-ca91-4936-a988-a3f264075fb8"  -> e24851e (e24851eed3cf9994ec47b42d8620aadc18e784c4)
```

## Live site

```
$ curl -s -o /dev/null -w '%{http_code}\n' https://livelens.pages.dev/
200
```

(A retry 20 s later after transient HTTP/2 resets also returned 200.)
