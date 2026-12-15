# Static deploy of the public experience

LiveLens has two halves with different runtime needs:

- **Public experience** — the landing page (`/`), the playground (`#playground`,
  `#playground/architecture`) and the recorded demo replay. These are a static
  bundle. The landing page and playground make no network request; the replay reads
  exactly three JSON artifacts from a same-origin server and no `/api/*` path, so
  nothing in the public bundle needs the Python API (GNAR-49: the replay route renders
  outside the live workspace poller and shows a `RECORDED` chip).
- **Workspace** — every `#home`, `#overview`, `#sources`, `#quarantine` … screen
  (all of them except `#replay`).
  It reads `/api/*` and the replay artifacts, so **the workspace requires the local
  runtime** (`scripts/local_up.py`: FastAPI control plane, SQLite projection and the
  artifact server). A static host cannot serve it; without the runtime every live
  workspace route renders the local-setup screen (GNAR-51) instead of a dashboard —
  the real start commands, a link to the recorded run that needs no runtime, and the
  failed probe's own message under Diagnostics. It never shows invented or zero
  measurements.

Nothing here publishes anything and no API key or hosted service is involved.

## Build

From `frontend/`:

```sh
npm ci
npm run build            # tsc --noEmit && vite build, output in frontend/dist/
```

Build revision: `vite.config.ts` runs `git rev-parse --short HEAD` (falling back to `dev`) and injects it as `__BUILD_ID__`, written into `<meta name="livelens-build">` and the footer `build` line so any retest can confirm which revision it is looking at.

The bundle is hostable at a subpath. Set the base before building:

```sh
VITE_BASE=/livelens/ npm run build      # assets resolve under /livelens/assets/…
VITE_BASE=/ npm run build               # default: hosted at the domain root
```

`LIVELENS_BASE` is accepted as a fallback when `VITE_BASE` is unset; the value must be `/`,
`./`, or a path that starts and ends with `/` (the build fails loudly otherwise).
Routing is hash-based, so a subpath needs no server rewrite rule: serve
`frontend/dist/` as-is and open `https://host/livelens/`.

To check the built bundle locally, serve the folder with any static file server, for
example:

```sh
python3 -m http.server 8080 --directory frontend/dist
# open http://127.0.0.1:8080/            (root build)
# open http://127.0.0.1:8080/livelens/   (subpath build, contents copied there)
```

A subpath build assumes the folder is actually mounted at that path; copy
`frontend/dist/` into a `livelens/` directory of the served root for the local check.

## Runtime for the workspace

```sh
python3 scripts/local_up.py       # API + replay artifact server on loopback
cd frontend && npm run dev        # Vite dev server proxies /api to the API
```

In a production-style deployment the static host must proxy `/api/*` to the FastAPI
process and serve `/demo.json`, `/manifest.json` and `/pipeline_run.json` from the
replay artifact server; otherwise the workspace and the recorded replay show their
explicit "unavailable" states.
