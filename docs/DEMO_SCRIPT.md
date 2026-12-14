# Demo script — two minutes through the public experience

A scripted walkthrough that a presenter can follow on a fresh checkout. It runs in the browser and,
for the first three parts, needs **no Docker, no broker, no account and no credential**. Only the last
step (the workspace) needs the local runtime, and the script says exactly when.

Two ways to serve the public bundle:

```sh
cd frontend
npm ci
npm run dev            # Vite dev server; open the printed URL (usually http://127.0.0.1:5173)
```

A production static build works the same way (`npm run build` then serve `frontend/dist/`; see
[`STATIC_DEPLOY.md`](STATIC_DEPLOY.md)). Timing below is what a viewer sees, not a benchmark.

---

## Steps

### 1. Landing page — the one-screen story (~20 s)

Open `/` (the empty hash). The public header shows **Playground** and **Workspace** links.

**Viewer should see:** the eyebrow `LIVE DATA OBSERVABILITY`, the headline *"See the whole journey of
live data."*, and two buttons — **Open the playground** and **Open the workspace**. Below that, the
five-stage strip (Collect · Store · Clean · Analyse · Deliver) and sections on what LiveLens is, who it
helps, why workload classification matters, how failures propagate, and how to experiment. A footer
note states the page runs with no backend.

*Say:* "This is a small, local-first pipeline for real public feeds — not a hosted product. The page
and the playground need nothing; the workspace needs a local runtime, which we'll reach last."

### 2. Playground — diagnosis in one scenario (~60 s)

Click **Open the playground** (or `#playground`). Leave the scenario on **Normal processing**, then
switch it to **Source connection failure** and press **Play**.

**Viewer should see:** a SIMULATION chip in the header; five stage cards, each with a purpose, its
technology (Source adapters, Kafka and Bronze, Silver, Gold, API and dashboard), a semantic state, and
simulated counts; a step counter (e.g. *Step 4 of 8*). At step 4 the **Collect** card turns red
**Failed**, and Store / Clean / Analyse / Deliver turn amber **Degraded** — never all red. The
per-step text says what happened, what still works, and the recovery (retry with backoff, keep offsets,
drain the backlog). The record table labels each row **RECORDED** with an `evidence/captures/…` path or
**SYNTHETIC**.

*Say:* "One stage fails; the ones downstream degrade because their input is late, not because they
broke. That distinction is what the workspace shows for real."

*Controls to try:* **Pause / Resume / Step forward / Reset**, and the 0.5× / 1× / 2× speed selector
(all keyboard operable). Under `prefers-reduced-motion` the flow animation stops but the counts still
update.

**No runtime required.** This page makes zero network requests.

### 3. Architecture checker — judgement before build (~25 s)

Click the **Architecture checker** tab (or `#playground/architecture`). Load the starter
**"High-rate stream with in-memory buffering"**, then switch to **"Continuous SSE with Kafka and
Spark"**.

**Viewer should see:** a form of design inputs on one side and a findings list on the other. For the
in-memory starter, an **Error** (ARCH-001: continuous job with checkpointing off) and an **Error**
(ARCH-009: in-memory buffering at a high rate). For the Kafka+Spark starter, findings that flip toward
**Passed** where the design supplies an identity strategy, a checkpoint and a late-event policy; an
**insufficient information** result where a field is blank. Each finding expands to show the exact
values and arithmetic it used. No score is displayed.

*Say:* "Every rule is one decision this repository actually made — offsets committed after the write,
a deterministic event id, no exactly-once claim. It's a conceptual check, not a deployment plan."

**No runtime required.**

### 4. Workspace — against the local runtime (~20 s, runtime required)

This is the step that needs the stack. Start it in a second terminal:

```sh
python3 -m venv ~/.capy/work/venvs/livelens
~/.capy/work/venvs/livelens/bin/pip install -r requirements.txt
LIVELENS_PROJECT=mylens LIVELENS_API_PORT=8000 LIVELENS_KAFKA_PORT=9192 LIVELENS_SOURCE=none \
  ~/.capy/work/venvs/livelens/bin/python scripts/local_up.py
```

Wait for the supervisor to print the dashboard URL (about 30 s from a fresh clone), then click
**Workspace** (or `#home`).

**Viewer should see:** the **Workspace home**. With no source running it shows the **idle** variant:
the add / validate / start steps and a link to open the playground beside the recorded replay. Add a
source (`LIVELENS_SOURCE=wikimedia` on a restarted run) to see the **active** variant with per-source
cards and a pipeline summary; a source that failed shows the **failure** variant with its recorded
`last_error`. The rail lists Overview, Pipeline Health, Data Explorer, Sources, Quarantine, Data
quality, Consumer & recovery, Alerts and Recorded runs. Evidence screens that have no value render
**"not measured"** rather than a number.

*Say:* "Every value here comes from the read-only API or a hash-verified recording, never a timer or a
guess. Where the API has nothing, the screen says so."

**Runtime required.** Without `scripts/local_up.py` the workspace screens correctly show that the API
did not answer — they do not invent data. The landing page, playground and checker never need it.

---

## What this walkthrough does and does not show

- It shows the two experiences and the boundary between them: a backend-free sandbox for learning and
  a runtime-backed workspace for operation.
- It shows that failures are modelled as a dependency path, not a single red light, and that the
  playground never presents simulated counts as measured.
- It does **not** prove delivery guarantees, live-feed completeness or source authenticity. The
  playground makes no delivery claim; the recorded replay's hashes prove file integrity, not where the
  data came from. See [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md).

A separate recording of the recorded-replay path (no Docker at all) is in
[`DEMO_2MIN.md`](DEMO_2MIN.md).
