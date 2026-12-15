# Post-refinement targeted verification — 2026-12-15

Independent, read-only verification of `main` at `6df427a` (merge of PR #40 checker/workspace and
PR #41 landing/playground) on worktree `GNAR-9-post`. No product code was changed. The harness
drives the real built UI over the Chrome DevTools Protocol (no Playwright); assertions read the DOM
and computed styles, not screenshots.

## Environment

- Host: opstree-Latitude-3410 (Linux x86_64), device workspace.
- Repository: `/home/geeteshsingh/Downloads/Gnarchify`, `main` = `6df427a`.
- Frontend: production build of `frontend/` (`vite build`, 76 modules, 455.97 kB JS) served by
  `vite preview` on `127.0.0.1:5250` with the repo's `/api` and replay proxy.
- Backend: live local stack, project `gnar9post`, headless (`scripts/local_up.py`,
  `LIVELENS_DASHBOARD=off`): Kafka on `9200` (`gnar9post-kafka`, healthy), consumer, read-only API
  on `8100`, verified replay origin on `8101`.
- Browser: Google Chrome 154.0.8037.57, `--headless=new`, CDP on `9512`.
- Node v22.23.1, Python 3.12.3.

Command used (per item): `node ~/.capy/work/gnar9post/verify_{playground,checker,workspace,journey,safety}.mjs`.
Raw per-check transcripts: `item1_playback.json`, `item2_checker.json`, `item3_workspace.json`,
`item4_journey.json`, `item5_safety.json` in this folder.

## Result summary

| # | Item | Result |
|---|------|--------|
| 1 | Playback single control + toolbar + scrubber + motion | pass (18/18) |
| 2 | Checker Basic/Advanced persistence, mobile tablist, rule values | pass (13/13) |
| 3 | Workspace Overview now/attention/next-action, controls, no 404 | pass (9/9) |
| 4 | Journey C live smoke + rail groupings | pass (11/11) |
| 5 | Safety re-check (no network, advanced reachable, unknown grey) | pass (7/7) |

Visual judgement (composition, spacing, colour craft) is the Founder's; this report is DOM- and
computed-style evidence only.

## 1. Playback — pass

- **Single context-sensitive control cycles correctly.** From step 1 the button reads **Play**
  (`data-toggle-state="play"`); click → **Pause** with status `playing at 1×`; a tick advances to
  step 2; click → **Resume** (`data-toggle-state="resume"`, status `paused`); click → plays to the
  last of 7 steps → **Restart** (`data-toggle-state="restart"`, status `scenario complete`); click
  **Restart** → back to step 1 and playing.
- **Paused ≠ advancing.** With the control on Resume, `data-step-index` stayed `1` across a 2.3 s
  wait and `document.getAnimations()` had 0 running animations (`{before:1, after:1}`).
- **Compact toolbar.** `Step` advanced exactly one step and paused (`index 0 → 1`, state
  `resume`); `Reset` returned to step 1 (`state play`); the three speed buttons
  `0.5×/1×/2×` each set `aria-pressed="true"` when chosen.
- **Step scrubber is faithful.** Setting the range to `max` (step 7 of 7) put `data-step-index`,
  the range `value`, the label `7/7`, and `aria-valuetext "Step 7 of 7: Steady state continues"`
  in agreement and moved the control to `Restart`. Setting it back to `0` gave `1/7` on step 1
  (`Play`). Setting `3` reported `Step 4 of 7: Gold windows close` — exactly the step it shows.
- **`prefers-reduced-motion: reduce`** (emulated via CDP): `document.getAnimations().length === 0`
  and playback still advanced a step (`index 1`, `playing at 2×`), matching the on-page note that
  counts still update without the pulse.
- **No network on interaction.** Zero non-same-origin and zero `/api` requests during play, scrub,
  step and reset (3 same-origin asset requests total).

Screens: `play_01_initial.png` … `play_07_reduced_motion.png`.

## 2. Checker — pass

- **Basic/Advanced split persists.** Advanced starts collapsed (`aria-expanded="false"`,
  `#cw-advanced-fields.hidden`). Opening it and reloading the same hash keeps it open
  (`aria-expanded="true"`, `hidden=false`); closing and reloading keeps it closed.
- **Rule values match a hand recomputation.** Loaded starter *Continuous SSE with Kafka and Spark*
  (rate 2500 ev/s, size 2048 B, retention 2 d), set Checkpointing = Off and Broker retention
  capacity = 100 GB, then Validate. ARCH-001 fired `error` with used values Workload `streaming`,
  Processing engine `spark`, Checkpointing `no`. ARCH-003 fired `error` with:

  | Input | UI value | Hand computation |
  |---|---|---|
  | Event rate | 2500 | 2500 |
  | Event size | 2048 | 2048 |
  | Retention | 2 | 2 |
  | Broker capacity (GB) | 100 | 100 |
  | Retained volume (bytes) | 884736000000 | 2500×2048×86400×2 = 884,736,000,000 |
  | Broker capacity (bytes) | 100000000000 | 100×1e9 |
  | Retained / capacity | 8.85 | 884736000000/100000000000 = 8.84736 → 8.85 |

- **Mobile tablist (390×844).** `Configure/Architecture/Findings` is a `role="tablist"` visible
  only ≤767 px. With focus on a tab: ArrowRight → Architecture (focused, `aria-selected="true"`,
  only `cw-panel-diagram` visible), ArrowRight → Findings (only `cw-panel-findings`), ArrowLeft →
  Architecture. Roving tabindex holds (exactly one tab `tabindex="0"`, the selected one) and
  exactly one panel is displayed at a time (`.cw-col.is-active`); the others compute `display:none`.

Screens: `checker_01_findings_desktop.png`, `checker_02_mobile_architecture.png`,
`checker_03_mobile_findings.png`.

## 3. Workspace — pass

- `#home` renders all three priority cards: **Now** (`data-priority="now"`, with
  `overview-last-interval` and `overview-active-sources`), **System condition / attention**
  (`data-priority="attention"`), and **Next action** (`data-priority="action"` with
  `data-testid="overview-primary"`). In the empty idle state this correctly reads `0 of 0` sources,
  "no recorded minute window yet", empty attention, and "Add a source".
- **Mobile order.** At 390 px the flex order is now(0) → action(1) → attention(2); measured tops
  `now 318 < action 491 < attention 640`, so Next action precedes the attention list.
- **Every operational control exists.** Rail shows Playground, Overview, Sources, Data Journey,
  Explore Data, Alerts, Recorded Runs, plus the Advanced group (Quarantine, Data quality,
  Consumer & recovery).
- **No 404s.** All ten screens (`home, overview, sources, pipeline, explore, alerts, replay,
  quarantine, quality, consumers`) rendered a `<main>` with a heading and matched no 404 /
  not-found / error text; no same-origin 4xx/5xx responses were observed during the sweep.

Screens: `workspace_01_overview_desktop.png`, `workspace_02_overview_mobile.png`.

## 4. Journey C — live stack (`gnar9post`) — pass

Driven through the real Sources UI against the running stack:

| Step | Result | DOM evidence |
|---|---|---|
| Open Sources | pass | empty state `data-testid="sources-empty"` |
| Add source (Wikimedia SSE, UA set) | pass | row appears, `data-source-id=19c5c1b1…`, state `inactive` |
| Validate | pass | `data-testid="validate-result"` → tag `Valid`, text "event stream reachable; first frame parsed" |
| Preview | pass | `data-testid="preview-table"` with 5 rows |
| Start | pass | state `connecting` → `running` |
| Records increase | pass | row records `0 → 361`; `/api/metrics/windows` total `762 → 846` |
| Pause | pass | `data-state="paused"` |
| Resume | pass | `connecting` → `running` |
| Disconnect | pass | `data-state="inactive"`, records retained (`1209`) |
| Rail groupings hid nothing | pass | all 10 screens reachable with headings |

Screens: `journey_00_sources_initial.png` … `journey_08_disconnected.png`.

## 5. Safety re-check — pass

- **Playground is offline.** Across play/step/scrub/reset, every request stayed same-origin; zero
  external hosts and zero `/api` calls. The landing page likewise made no `/api` call.
- **Advanced screens reachable in one click.** After opening the Advanced rail group, one click
  each reached Quarantine (`#quarantine`), Data quality (`#quality`), Consumer & recovery
  (`#consumers`), each with a `<main>`.
- **Unknown states stay grey.** The idle condition tag is `.tag.unknown`, icon `?`, computed
  `background-color rgb(238,238,239)` — equal to `--color-state-unknown-bg` (#EEEEEF) and distinct
  from `--color-state-healthy-bg` (#E5F0EA). No `.tag.healthy` present in that state.

Screen: `safety_01_unknown_grey.png`.

## Not verified here

- Visual/aesthetic judgement (hierarchy, spacing, brand feel) — reserved for the Founder.
- Full A–E journey regression — intentionally out of scope; this is the targeted re-check only.
- Long-run stability, multi-source concurrency, and failure-injection recovery (C12–C13 of the
  earlier acceptance run) were not repeated.
