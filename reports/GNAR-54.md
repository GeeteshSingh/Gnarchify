# GNAR-54 — Deployment truth, build revision id, honest landing copy

PR: GeeteshSingh/Gnarchify#51 · branch `GNAR-54-Deployment-truth`
Base after final rebase: `2a1ef6d` (main, after #50/GNAR-55 and #52/GNAR-56 merged). No merge, no deploy.

Conflict resolution: first rebase onto `d6a1a09` had one conflict in `docs/EVIDENCE.md` (both appended a section) — kept both. Second rebase onto `2a1ef6d` applied cleanly (GNAR-56 had already merged GNAR-55). Their GNAR-55 changes (stage-named reconciliation, zero-pending omission, shared rule-outcome formatter) and GNAR-56 changes (tooltip right-anchor flip, scoped `overflow-wrap`, desktop checker pane, `responsive-harness.mjs`) are merged verbatim and untouched. My additions re-applied on top. Geometry and overflow re-measured against `2a1ef6d`.

## A. Deployment-truth table

| Question | Answer | Evidence |
|---|---|---|
| `origin/main` tip | `8a902ee567aae8e7f726ebb0e763cf5eb0797c5c` | `git rev-parse` |
| Newest production deployment | `91b4ff79-7055-4acf-8f09-f30175fd8725`, source `8a902ee` | captain NOTES; `wrangler pages deployment list` could not authenticate here (no `CLOUDFLARE_API_TOKEN`) |
| Live `/assets/*.js` sha256 | `cbc3c592312a9e493e28f8557bcbd2074a48430d75d6372dbb29bfb52eff616c` = fresh build of `8a902ee` | `sha256sum` + `cmp` identical |
| Live `/assets/*.css` sha256 | `dfa6c0f5957904303d68e69c6858f1840afc1e8a14be15b42446a22302a39131` = fresh build of `8a902ee` | `sha256sum` + `cmp` identical |
| Live `/index.html` sha256 | `96f954e183e91e0a508bd4460e5a0e12710bb0ffd49c6f3128374063e5430531` = fresh build of `8a902ee` | `sha256sum` + `cmp` identical |
| Stale deployment? | No — served bundle hashes equal a build of current `origin/main` | above |
| Cached bundle? | No — `cache-control: max-age=0, must-revalidate` on HTML and assets; ETag `49e443f3…` returns `304`; content-addressed filenames | headers + conditional GET |
| Duplicate rendering path? | None — one `createRoot(#root)`, `hydrateRoot` only inside React DOM library, one entry module | source + served-JS grep |
| Incomplete correction? | None — served JS contains `runtime was never reached` ×1, `Open recorded run` ×1, `Recorded Run` ×2 | served-JS grep |

**Verdict:** an independent retest was looking at the current build. No defect found.

Full detail: `evidence/dot_retest_deployment_truth_2026-12-15.md`.

## B/C/D — what shipped

- **Build id** — `vite.config.ts` runs `git rev-parse --short HEAD` (fallback `dev`), injects `__BUILD_ID__` and a `<meta name="livelens-build" content="<sha>">` tag; `PublicShell` renders one quiet monospace `build <sha>` line absolutely positioned in the existing footer (zero layout impact). Only the short SHA is exposed. Documented in `docs/STATIC_DEPLOY.md`.
- **Landing copy** (exact new strings):
  - Hero note: `Simulated walkthrough — the playground and architecture checker use example values; the Engineering Workspace needs a local runtime.`
  - What it is: `A local-first pipeline: source → broker → Bronze → Silver → Gold → read-only API. Connected ingestion runs locally, not here.`
  - How to experiment: `Step each scenario in the playground. The recorded run at #replay is a real USGS run from 2026-12-06, replayed — not live.` with link `Open the recorded run`.
- **Entry points** before click: landing workspace CTA has the adjacent hero note above; header `Workspace` link shows `· needs a local runtime` (wide) and `· local` (≤767px) inline.

## Geometry (vs a baseline build of `8a902ee`)

| Element | 1440×900 Δ | 390×844 Δ |
|---|---|---|
| Header (`.public-bar`) | 0.00 px | 0.00 px |
| `h1` | 0.00 px | 0.00 px |
| Primary CTA | 0.00 px | 0.00 px |
| Secondary CTA | 0.00 px | 0.00 px |
| Footer children | 0.00 px | 0.00 px (page-flow only; see note) |

The landing fits exactly in the 1440×900 viewport on the base, so copy was tuned to stay at 900 px total (no scrollbar introduced → no 15 px width shift). Raw measure: `evidence/gnar54_2026-12-15/geometry.json` (re-run vs `2a1ef6d`: header/h1/CTAs 0.00 px at 1440 and 390).

## Verify

- `npm run build` + `vite preview`: pass.
- `npm test`: 160 pass / 0 fail; `tsc --noEmit`: clean.
- `landing-harness.mjs` (extended): build id matches built revision, three-mode copy present, both entry points qualified; axe 0, painted contrast 0, no horizontal overflow at 390, both themes, 1440/390.
- `responsive-harness.mjs` (GNAR-56, verbatim): **OK — overflow matrix 64 cases**, desktop checker panes scroll independently at 1363 and 1440; 0 horizontal overflow anywhere in the matrix.
- Screenshots: `evidence/gnar54_2026-12-15/landing-*.png` (light/dark, 1440/390, full page).

## Skipped / caveats

- `wrangler pages deployment list` was not re-run: no `CLOUDFLARE_API_TOKEN` in this shell. Deployment id/Source cited from the captain's recorded release; the bundle-hash comparison is the authoritative proof.
- Footer children shift at 390 is the page content above growing (required copy), not the build line (absolutely positioned, 0 px effect); header/hero/CTAs remain 0.00 px.
