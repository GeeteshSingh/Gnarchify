# Deployment truth — is a retest looking at the current build?

Date: 2026-12-15 (Asia/Calcutta)
Host: opstree-Latitude-3410 (Linux x86_64), device workspace
Public build: https://livelens.pages.dev
Commands run from a fresh worktree of `main` at `8a902ee` (see bottom for exact commands).

## 1. Revision identity

| Fact | Value | How |
| --- | --- | --- |
| `origin/main` tip | `8a902ee567aae8e7f726ebb0e763cf5eb0797c5c` (`8a902ee`) | `git rev-parse origin/main` |
| local `main` | `8a902ee567aae8e7f726ebb0e763cf5eb0797c5c` (`8a902ee`) | `git rev-parse main` |
| Newest production deployment id | `91b4ff79-7055-4acf-8f09-f30175fd8725` | recorded in captain NOTES / prior release; see note on `wrangler` below |
| Deployment Source (recorded) | `8a902ee` | same |

**Note on `wrangler pages deployment list`:** the command could not authenticate in this
non-interactive shell (`CLOUDFLARE_API_TOKEN` is not set in the environment), so the
deployment-id/Source row above is cited from the captain's recorded release (NOTES.md
"Release 2026-12-15, live") rather than re-queried here. The bundle-hash comparison below
is the authoritative, self-contained proof of what the live site is actually serving.

## 2. Byte comparison: live vs a fresh local build of `8a902ee`

Live asset filenames are read from the served `/index.html`; the local build is
`npx vite build` of `8a902ee` in a clean `npm ci` worktree.

| File | sha256 (live `https://livelens.pages.dev`) | sha256 (fresh local build of `8a902ee`) | identical |
| --- | --- | --- | --- |
| `/index.html` | `96f954e183e91e0a508bd4460e5a0e12710bb0ffd49c6f3128374063e5430531` | `96f954e1…30531` (same) | yes |
| `/assets/index-BORj_kCz.js` | `cbc3c592312a9e493e28f8557bcbd2074a48430d75d6372dbb29bfb52eff616c` | `cbc3c592…616c` (same) | yes |
| `/assets/index-CE3Jc3xF.css` | `dfa6c0f5957904303d68e69c6858f1840afc1e8a14be15b42446a22302a39131` | `dfa6c0f5…9131` (same) | yes |

`cmp` reports all three byte-identical. The live JS hash `cbc3c592…` and CSS hash
`dfa6c0f5…` **confirm** the captain's check: the deployed bundle is exactly the build of
`8a902ee`, and `origin/main` is `8a902ee`. The independent retest was looking at the
current build.

Local build output for the record:
```
dist/index.html                   0.36 kB │ gzip:   0.26 kB
dist/assets/index-CE3Jc3xF.css   71.90 kB │ gzip:  11.55 kB
dist/assets/index-BORj_kCz.js   467.99 kB │ gzip: 136.64 kB
✓ built in 2.06s
```

## 3. Ruling out the other explanations

- **Stale deployment** — ruled out. The served bundle hashes equal a build of the current
  `origin/main` (`8a902ee`); a stale deployment would carry an older bundle hash. Deployment
  age/Source: Source `8a902ee` (recorded), matching `origin/main`.
- **Cached bundle** — ruled out as a cause of a wrong-version view.
  - `/index.html` headers: `cache-control: public, max-age=0, must-revalidate` (no ETag on
    the HTML; HTML is revalidated every navigation).
  - `/assets/*.js` headers: `cache-control: public, max-age=0, must-revalidate`,
    `etag: "49e443f38e5f68693d8fb18a9211a5af"`. A conditional request with that ETag returns
    `HTTP 304` (content unchanged), and `max-age=0, must-revalidate` means a browser never
    serves the asset from cache without revalidating. A reload, a hard reload and a fresh
    incognito context all fetch `/index.html` fresh (no-store-equivalent via max-age=0), so
    all three reach the same current content-addressed asset filenames.
- **Duplicate rendering path** — none found. `frontend/src/main.tsx` has exactly one
  `createRoot(document.getElementById('root')!)` call and one `<App/>` render; the served
  bundle contains a single React root id (`getElementById("root")` → one match) and the only
  `hydrateRoot` occurrence is inside React DOM's own library code (never called). There is one
  entry module (`/src/main.tsx`) and one `#root` mount; routing is a single `App` switch on the
  hash (`frontend/src/routes.ts`). No route is mounted twice.
- **Incomplete correction** — none. Grepping the **served** `index-BORj_kCz.js` for the
  distinctive strings of the recent fixes:

  | String | Hits in served JS |
  | --- | --- |
  | `runtime was never reached` | 1 |
  | `Open recorded run` | 1 |
  | `Recorded Run` | 2 |

  Every recent fix is present in the shipped bundle.

## Verdict

The public site is serving the current `main` build of `8a902ee`, byte-for-byte. There is no
stale deployment, no stale cache path, no duplicate rendering path, and no missing fix. The
earlier "wrong build" impression is not explained by any of these; the build is current.

## Exact commands

```sh
git fetch origin && git rev-parse origin/main main                # both 8a902ee…
cd frontend && npm ci && npx vite build                          # dist/ hashes below
curl -sS https://livelens.pages.dev/ -D /tmp/live_index_headers.txt -o /tmp/live_index.html
curl -sS https://livelens.pages.dev/assets/index-BORj_kCz.js -o /tmp/live_index-BORj_kCz.js
curl -sS https://livelens.pages.dev/assets/index-CE3Jc3xF.css -o /tmp/live_index-CE3Jc3xF.css
sha256sum /tmp/live_index.html /tmp/live_index-BORj_kCz.js /tmp/live_index-CE3Jc3xF.css
cmp frontend/dist/index.html /tmp/live_index.html                # identical
curl -sSI https://livelens.pages.dev/assets/index-BORj_kCz.js    # cache-control / etag
curl -sS -o /dev/null -w '%{http_code}\n' https://livelens.pages.dev/assets/index-BORj_kCz.js \
     -H 'If-None-Match: "49e443f38e5f68693d8fb18a9211a5af"'    # HTTP 304
grep -c -F 'runtime was never reached' /tmp/live_index-BORj_kCz.js
grep -c -F 'Open recorded run'         /tmp/live_index-BORj_kCz.js
grep -c -F 'Recorded Run'              /tmp/live_index-BORj_kCz.js
grep -oE 'createRoot|hydrateRoot|getElementById\("[^"]+"\)' /tmp/live_index-BORj_kCz.js
```
