# LiveLens V2 release candidate — handover

Branch `GNAR-83-v2-phase2a`, PR #68 → `v2`. Everything here was measured on this device on
2026-12-29/30; the durable records are under `evidence/` and indexed in `docs/EVIDENCE.md`.
No merge, no tag, no deploy has been made — that is the founder's decision.

## 1. One preview to open

- **Preview**: `http://127.0.0.1:8460` — the built `frontend/dist` served with gzip, `/api` proxied
  to the live local runtime on `127.0.0.1:8151` (a clean install: fresh venv, fresh data directory,
  fresh Kafka volume, real Wikimedia RecentChanges ingestion plus a USGS source added through the
  UI). Nothing on this preview calls a paid service.
- **Runtime** (if the founder wants to restart it):
  ```bash
  LIVELENS_PROJECT=rc2d LIVELENS_LOCAL_ROOT="$HOME/.capy/work/livelens-rc2d" \
  LIVELENS_API_PORT=8151 LIVELENS_KAFKA_PORT=9198 LIVELENS_SOURCE=wikimedia \
  LIVELENS_USER_AGENT="LiveLens founder check/1.0 (you@example.com)" LIVELENS_DASHBOARD=off \
  ~/.capy/work/venvs/gnar83-clean/bin/python scripts/local_up.py --no-dashboard
  ```
  `scripts/local_up.py --status` prints the run contract; `--down` stops it; `--remove-volumes`
  deletes the Kafka volume.

## 2. Route map

| Route | What it is | Built in |
|---|---|---|
| `/` | Flume landing: headline, five-stage mechanism (WebGL with Canvas 2D fallback), scenarios, phases | 2A |
| `#lab` | Pipeline laboratory: deterministic scenarios, stage inspection, record explanations, scrubbing, playback | 2B |
| `#onboarding` | Guided source flow: Source → Validate → Review → Start | 2A |
| `#ws` (overview) | Engineering workspace: four readings with unit/window/source/scope, five-mechanism stage, charts with data tables, stage health, Lumen answers | 2C |
| `#ws?view=sources` | Sources with lifecycle controls (start / pause / resume / disconnect) | 2C |
| `#ws?view=explore` | Records & fields (Bronze / Silver / Gold) | 2C |
| `#ws?view=quarantine` | Quarantine / dead letters | 2C |
| `#ws?view=alerts` | Anomaly evidence, uncalibrated wording kept | 2C |
| `#ws?view=runs` | Recorded run list (static, zero `/api` calls) | 2C |
| `#sources` | **V1 Sources screen**: add, validate, preview, lifecycle, inspect | V1, kept |
| `#explore` | **V1 Data Explorer**: record detail and CSV export | V1, kept |
| `#pipeline`, `#quality`, `#consumers`, `#source?id=…` | **V1 screens** linked from the workspace rail | V1, kept |
| `#replay` | **V1 Recorded run** detail (RECORDED · NOT LIVE) | V1, kept |
| `#playground`, `#playground/architecture` | **V1 playground and architecture checker** | V1, kept |

Folded V1 hashes: `#home` and `#overview` → `#ws`; `#quarantine` → `#ws?view=quarantine`;
`#alerts` → `#ws?view=alerts`.

## 3. Feature parity (V1 ↔ V2)

`docs/V2_PARITY_MATRIX.md` is the full matrix. Every V1 capability is reachable in this candidate:
the ones rebuilt in the Flume identity open at the V2 routes above; the ones not yet rebuilt stay on
their V1 screens and are linked from the workspace rail and the header. Named gaps: V2 has no
record-detail/CSV-export panel (kept in V1 `#explore`), no add/validate/preview form (kept in V1
`#sources`), no component graph (kept in V1 `#pipeline`), no quality/consumer views (kept in V1), and
V2's analytics windows are 15 / 60 / 240 minutes rather than V1's 1H / 6H / 24H.

## 4. Acceptance results

`evidence/v2_rc_acceptance_2026-12-30.md` holds the commands, raw observations and the evidence for
every item below:

- Clean install → live ingestion (Wikimedia SSE) → Bronze → Silver → API → the V2 workspace.
- A real public source added through the UI (USGS `all_hour`), validated, previewed, started,
  paused, resumed and disconnected.
- Persistence across an application restart.
- Reliability: upstream SSE drop (finding, see below), broker outage, API offline, browser refresh,
  WebGL context loss, malformed-record boundary, backpressure (laboratory).
- Performance: Lighthouse mobile on `/`, `#lab`, `#onboarding`, `#ws`; the workspace under sustained
  ingestion; a 60-minute continuous-ingestion soak with memory samples.
- Accessibility: axe and painted-contrast coverage (V2 harnesses) and the pre-existing V1 findings.

## 5. Known limitations and technical debt

`docs/KNOWN_LIMITATIONS.md` §15–17 and §18 (release candidate) — the folded-hash behaviour, the V2
gaps, the harness disposition, the CLS answer, the V1 contrast findings and the reliability limits.

## 6. Demonstration and comparison artefacts

- `renders/v2-phase2d/interaction.mp4` — continuous tour: landing → laboratory (scenario, failure,
  recovery) → onboarding → workspace against the live runtime → mobile.
- `renders/v2-phase2d/artboard-comparison.html` (+ `.png`) — integrated build against the approved
  artboards.
- `renders/v2-phase2d/shots/` — captures per route, theme and breakpoint;
  `renders/v2-phase2d/lighthouse/*.json` — full Lighthouse runs.

## 7. Deploy and rollback

`docs/V2_DEPLOY_READINESS.md` — documented and **not executed**: exit criteria, the tag/build/serve
steps, and the rollback anchors (`v1.0.0`, `v1.0.0-rc.1`, `991bd7a`, `7cfbe04`, `27c1a7d`, `191b43c`).

## 8. Founder testing checklist

`docs/V2_FOUNDER_CHECKLIST.md` — a click-through list with what to do and what would be a finding.
