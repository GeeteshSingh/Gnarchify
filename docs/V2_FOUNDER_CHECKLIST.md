# LiveLens V2 release candidate — founder testing checklist

A checklist the founder can run without reading the code. Every line names what to do, what you
should see, and what would make it a finding. It works against a local run on your own machine
(nothing here needs a paid service, an account, or a key).

## 0. Start the candidate (one command, clean install)

```bash
# from a fresh clone of the repository, on the candidate branch
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cd frontend && npm ci && npm run build && cd ..

# a fresh data directory, a fresh Kafka volume, a real public feed (Wikimedia SSE)
LIVELENS_PROJECT=rc \
LIVELENS_LOCAL_ROOT="$HOME/.capy/work/livelens-rc" \
LIVELENS_API_PORT=8151 \
LIVELENS_KAFKA_PORT=9198 \
LIVELENS_SOURCE=wikimedia \
LIVELENS_USER_AGENT="LiveLens founder check/1.0 (you@example.com)" \
LIVELENS_DASHBOARD=off \
.venv/bin/python scripts/local_up.py --no-dashboard
```

Then serve the built frontend against that API (any static host; a loopback server is enough):

```bash
python3 -m http.server 8460 --directory frontend/dist --bind 127.0.0.1
# for the API to be reachable from the bundle, put a proxy in front of /api → 127.0.0.1:8151
```

Open **http://127.0.0.1:8460/**.

- [ ] The landing paints the headline and the five-stage mechanism; no console errors.
- [ ] `#lab` opens the pipeline laboratory; `#onboarding` opens the guided source flow; `#ws` opens
      the workspace and shows readings (not the local-setup screen).

## 1. Navigation and parity

- [ ] The header carries Architecture, Lab, Onboarding, Workspace.
- [ ] `#home`, `#overview`, `#quarantine`, `#alerts` land on the V2 workspace.
- [ ] `#sources`, `#explore`, `#pipeline`, `#quality`, `#consumers`, `#replay`, `#source?id=…`,
      `#playground`, `#playground/architecture` still render their V1 screens.
- [ ] Every V1 screen is reachable from the workspace rail.
- [ ] `docs/V2_PARITY_MATRIX.md` matches what you see.

## 2. Add, validate, preview, run and stop a real public source (through the UI)

- [ ] Open `#sources` → **Add source** → **USGS polling** → leave the endpoint empty → **Add source**.
      The row appears, state Inactive.
- [ ] **Validate** → "Valid · feed reachable; N features parsed" (a real upstream request).
- [ ] **Preview** → a small table of real records with timestamps.
- [ ] **Start** → state Connecting, then Running with "Streaming confirmed by the API".
- [ ] **Pause** → "Paused by the API; no records are being accepted." Then **Resume**.
- [ ] **Disconnect** → Inactive, the adapter stops.
- [ ] A finding if any control is missing, the state text misleads, or the counts do not move.

## 3. Records through the pipeline

- [ ] `#ws` (overview): Records in window, Stored records, Throughput and Freshness all have a
      unit, a window, a source and a scope line ("operator configured; not verified from records").
- [ ] `#ws?view=explore`: Bronze / Silver / Gold tabs list records and the schema.
- [ ] `#ws?view=quarantine` and `#ws?view=alerts`: rows or an explicit empty state, never a mock.
- [ ] `#ws?view=runs` and `#replay`: the recorded run says RECORDED · NOT LIVE and makes no API call.
- [ ] A finding if simulated, recorded and live data are not visibly separated.

## 4. Restart and recovery

- [ ] Stop the stack (Ctrl-C), start it again with the same `LIVELENS_LOCAL_ROOT` and project.
      The readings come back, the configured source is still listed, the store kept its records.
- [ ] Stop the broker container only (`docker stop <project>-kafka`): the workspace says the broker
      is unreachable instead of showing a healthy pipeline, and no number turns into a zero.
- [ ] Stop the API only: the workspace shows the local-setup screen with the failed probe's own
      message, not a dashboard of zeros.
- [ ] Refresh the browser on any route: the same view comes back, no state is lost.

## 5. Accessibility and responsiveness

- [ ] At 390, 768 and 1440 px wide, on both themes (the ☀ toggle), nothing scrolls sideways and the
      header, rail and tables stay usable.
- [ ] Keyboard only: Tab through the landing, the lab and the workspace; every control shows a
      focus ring and Enter/Space activates it.
- [ ] `prefers-reduced-motion`: the lab scene stops animating.
- [ ] A screen reader announces the page title and one `h1` per view.

## 6. Failure paths worth trying on purpose

- [ ] Open `#lab` with `?nogl=1` in the URL: the mechanism renders on Canvas 2D and stays
      interactive.
- [ ] On a machine with WebGL, lose the context (or `?nogl=1`): scenario, step and selection survive.
- [ ] Disconnect the network: the landing still paints; the workspace shows the setup screen.
- [ ] Try a bad URL hash (e.g. `#nothing-here`): you land on a real screen, not a blank page.

## 7. What to read before signing off

- `docs/V2_PARITY_MATRIX.md` — V1 capability → V2 location, named gaps.
- `docs/KNOWN_LIMITATIONS.md` §15–17 — folded hashes, V2 gaps, harness disposition.
- `docs/V2_DEPLOY_READINESS.md` — deploy path and rollback anchors (documented, **not executed**).
- `evidence/v2_rc_acceptance_2026-12-30.md` — this round's acceptance results and evidence.
- `renders/v2-phase2d/interaction.mp4` — the end-to-end tour; `renders/v2-phase2d/artboard-comparison.html`
  — integrated build against the approved artboards.
