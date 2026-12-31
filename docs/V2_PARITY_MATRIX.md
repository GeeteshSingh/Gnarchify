# V2 Parity Matrix — V1 capability → where it lives in V2 (Phase 2D, 2026-12-29)

Branch `GNAR-83-v2-phase2a` (Phase 2D commit `c780f3d`), PR #68 targets `v2`. V1 production (`main`,
`v1.0.0`) is untouched.

Legend: **V2** = rebuilt in the Flume identity (landing, lab, onboarding, workspace at `#ws`);
**kept** = V1 screen still reachable and linked from V2 navigation; **folded** = the V1 hash now
resolves to the V2 surface.

| Capability | V1 location | V2 location | Status |
|---|---|---|---|
| Public landing | `#` `routes/Landing.tsx` | `#` Flume landing (V2) | **V2** (Phase 2A) |
| Deterministic five-stage walkthrough | `#playground` | `#lab` pipeline laboratory (V2) | **V2** (Phase 2B); V1 `#playground` kept out of navigation for its harness |
| Architecture checker (rules v1, findings) | `#architecture` (Flume shell, new) · `#playground/architecture` still resolves | same checker module; bounded-batch arithmetic per execution, non-applicable findings collapsed | **V2 shell + kept deep link** |
| Recorded run (hash chain, NOT LIVE) | `#replay` | `#ws?view=runs` summary + `#replay` detail, linked from the workspace rail | **V2 summary + kept detail** |
| Guided source onboarding | — (V2) | `#onboarding` | **V2** (Phase 2A) |
| Workspace overview / home | `#home`, `#overview` | `#ws` overview | **V2**, both hashes **folded** |
| Source management (list, start/pause/resume/disconnect) | `#sources` | `#ws?view=sources` (V2) and the V1 `#sources` screen, kept reachable | **both**; `#sources` is **not folded** |
| Source creation / validate / preview form | `#sources` | V1 `#sources` screen (add, validate, preview, lifecycle) | **kept V1**, reachable at `#sources` |
| Source detail + classification override | `#source?id=` | unchanged V1 screen, linked from the workspace rail | **kept** |
| Data Explorer — Bronze / Silver / Gold | `#explore` | `#ws?view=explore` | **V2**; `#explore` is **not folded** — the V1 screen stays reachable |
| Record detail + CSV export | `#explore` (record/export) | not rebuilt in V2 | **gap** — `#explore` stays V1 so the record detail and export remain reachable there |
| Quarantine (dead letters) | `#quarantine` | `#ws?view=quarantine` | **V2**, `#quarantine` **folded** |
| Alerts / anomaly evidence | `#alerts` | `#ws?view=alerts` | **V2**, `#alerts` **folded** |
| Data journey (component graph) | `#pipeline` | stage table in `#ws` overview; component graph stays V1 | **partial** — `#pipeline` not folded |
| Data quality evidence | `#quality` | linked from the workspace rail to the V1 screen | **kept**, not yet rebuilt |
| Consumer lag / recovery evidence | `#consumers` | linked from the workspace rail; buffer occupancy card reads `/api/v3/consumer-lag` | **partial** — V1 screen kept |
| Metric semantics (source, scope, unit, window) | per-screen captions | every V2 reading card and chart caption | **V2** |
| Runtime-required screen (static host) | `RuntimeRequired` in V1 shell | local-setup screen inside `#ws` (same commands, failed probe message, recheck) | **V2** |
| Every V1 harness / contract | `frontend/scripts/*` | V1 harnesses kept green; `landing-harness.mjs` and `workspace-hierarchy-harness.mjs` migrated to the V2 surfaces; `workspace-harness.mjs` retired (superseded by the hierarchy harness) | **done** |

## Named gaps

1. **Source creation, validate and preview forms** — V2 has the sources list with lifecycle
   controls and the onboarding flow; the add / validate / preview form is the V1 `#sources` screen,
   deliberately not folded so the full path stays reachable.
2. **Explore record detail and CSV export** — the V2 explore view lists Bronze/Silver/Gold rows
   and the schema; the record detail panel and export link are V1-only and `#explore` folds.
3. **Data journey component graph** (`#pipeline`) — V2 shows the five-stage health table; the
   full component/edge graph stays V1 and is not folded.
4. **Data quality and consumer/recovery screens** — reachable from the V2 rail as V1 screens;
   not rebuilt in the Flume identity.
5. **Architecture checker and recorded-run detail** — kept V1 screens, linked from V2 navigation.

These gaps are listed in `docs/KNOWN_LIMITATIONS.md` and in the PR body. None of them removes a V1
capability from the running product: every V1 screen remains reachable, and `#explore` was
deliberately left unfolded because the V2 explore view does not yet carry the record detail panel
and CSV export.
