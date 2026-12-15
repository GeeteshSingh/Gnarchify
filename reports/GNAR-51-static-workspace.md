# GNAR-51 — the public Workspace explains the local runtime

## Outcome

**PR:** GeeteshSingh/Gnarchify#47 — branch `GNAR-51-static-workspace`
**SHA:** `efffa0fef8c395dd7e464b219bee18baf1eaa1d8` (feature commit `c667eb6`)
**CI run:** [49512638658](https://github.com/GeeteshSingh/Gnarchify/actions/runs/49512638658) — all jobs green, including `RELEASE_GATE (built bundle + browser harnesses)` and `Tests, build and audits` (153/153 frontend tests).

### What a visitor now sees on the public workspace route

Opening `https://livelens.pages.dev/#home` (or any other live workspace hash: `#overview`,
`#pipeline`, `#explore`, `#sources`, `#quarantine`, `#quality`, `#consumers`, `#alerts`, `#source`)
on the static host renders the workspace shell with its own heading and one local-setup screen:

1. **This workspace runs against a local runtime** — says the Engineering Workspace reads a LiveLens
   runtime on the visitor's machine, that this page is the public static site with no API behind it,
   and that the page is not measuring anything: "These are not zero readings — the runtime was never
   reached." Then the real start commands from the README / `docs/LOCAL_RUN_CONTRACT.md`:

   ```
   python3 -m venv ~/.capy/work/venvs/livelens
   ~/.capy/work/venvs/livelens/bin/pip install -r requirements.txt
   LIVELENS_PROJECT=preview ~/.capy/work/venvs/livelens/bin/python scripts/local_up.py
   ```

   with the founder-required **Open recorded run** action (→ `#replay`), a **Recheck** button that
   re-runs the probe once, and no dead Retry.
2. **Still available on this public site** — links to `#playground`, `#playground/architecture`,
   `#replay`.
3. **Diagnostics** — the failed probe's own message (`GET /api/ingest/state — …`), so a JSON/parse
   failure stays visible instead of collapsing into "The API did not answer"; and the repo docs
   `docs/STATIC_DEPLOY.md`, `docs/LOCAL_RUN_CONTRACT.md` named.

The landing page's **Open Engineering Workspace** and the public bar's **Workspace** link now open
**Overview** (`#home`), not Activity (`#overview`).

The branch is selected only by the existing ingest probe (`unavailable && state === null`). With a
runtime answering, the live workspace — ingest probe, projection, counters, overrides — is unchanged,
and `#replay` keeps rendering outside the live poller.

### Reproduction and verification

- Reproduced each founder item on the deployed site first, with fresh browser contexts:
  `evidence/gnar51-static_2026-12-15/static-workspace-before.json` plus `before-*.png` (1440×900 and
  390×844). The real cause was visible in the trace: `GET /api/ingest/state` answered `200 text/html`
  (the SPA fallback), so the client parse failed and only the generic wall was shown.
- Built bundle without an API: `frontend/scripts/static-workspace-check.mjs` — assertions above,
  axe 0 at both viewports, no 390 overflow, actions keyboard reachable, no measurement values.
- Built bundle proxying the running `preview` stack (API 8010): `workspace-live-parity-check.mjs` —
  probe answered 200, no explanation panel, Activity retained = API `event_count` (25,228), Data
  quality = `/v3/data-quality` (25,228 / 0 / 4).
- `workspace-hierarchy-harness.mjs` on the built preview and a seeded API: `{"result":"pass","captures":13}`.
- `npm test` 153 pass (149 + 4 new), `tsc --noEmit` clean, `npm run build` clean.

Full detail and file index: `evidence/gnar51-static_2026-12-15.md`.

### Skipped / not done

- No deploy (the Captain deploys after approval), so the "after" captures are from the exact built
  bundle rather than from `livelens.pages.dev`.
- The release gate's landing harness pinned the old entry target; step 5 now asserts `#home` /
  `Overview` because that contract changed on purpose (`efffa0f`).
