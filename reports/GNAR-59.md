# GNAR-59 — Design-system consistency cycle

## Outcome

One coordinated design-system correction on branch `GNAR-59-design-system`, base `08f3115`, head `6de9e01`. The
product now renders from shared primitives and tokens across landing, playground, architecture
checker, replay and the workspace, and all six reported defects are fixed at their cause.

**Defects reproduced on the live build (`https://livelens.pages.dev`, source `08f3115`) then fixed:**

1. **EVENT / DEGRADED overlap** — reproduced with `intersect:true`, the degraded flag painted over the
   event badge (`elementFromPoint` returned `stage-flag`). Fixed by making the badge slot a wrapping
   flex row with the flag in normal flow. Verified non-intersecting at 390/768/1363/1440, both themes.
2. **Recorded Run tooltip/header covered by the banner** — reproduced: sticky `.replaybar` at `top:0`,
   `z-index:4` over the header's `z-index:3`; after scrolling, `elementFromPoint` at the mode-chip
   centre returned `replaybar`. Fixed: banner sticks at `top: size.header-bar` with `z-index:2`, below
   the header. Chip and tooltip stay on top.
3. **Sidebar background ends before the content** — reproduced: rail box `100vh−64px` on taller
   content. Fixed: the `.layout` grid paints the full-height raised column plus a 1px rule at
   `size.nav`, at every content height.
4. **Different logo/header/button treatments** — header was 53px on public routes and 64px in the
   workspace, logo at y8 vs y14, and the workspace primary button was black while the public primary
   was blue. Unified through `size.header-bar` (64), `size.logo` (28), one `Brand`, and one blue
   primary for `.action.primary` / `.button.primary` / `.primary-pill`.
5. **Inconsistent gutters and panel padding** — unified content gutter (`size.content-gutter`, 32) and
   panel inner padding (`size.panel-pad`, 16) on every route, and one page-title step
   (`font.size.title-lg`, 24) on all app routes.
6. **Repeated simulation labels / technical explanation** — consolidated to one disclosure per surface
   (landing keeps one demo chip + one line; playground one chip per surface; replay one banner + lead),
   evidence stays behind the existing `<details>`.

**Development-environment leakage removed.** The workspace local-setup screen printed
`~/.capy/work/venvs/livelens` paths. It now prints portable, repository-local commands
(`python3 -m venv .venv`, `.venv/bin/pip install -r requirements.txt`,
`LIVELENS_PROJECT=preview .venv/bin/python scripts/local_up.py`). Audited the built bundle and the
rendered DOM for `~/.capy`, `/home/`, `Gnarch`, `GNAR-`, `venvs`, dev-machine phrases, `TODO`/`FIXME`:
zero matches. `README.md` and `docs/LOCAL_RUN_CONTRACT.md` updated to match; the test that pinned the
old paths now asserts the portable contract.

**Shared primitives added:** `frontend/src/ui.tsx` (`PageHeading`, `SectionHeading`, `Button`) used by
the workspace, replay, runtime-required, playground and checker screens. New tokens in
`design-system/tokens.json` (`size.header-bar`, `size.logo`, `size.content-gutter`, `size.control`,
`size.control-sm`), projected to `tokens.css` by `scripts/build_tokens.py`. `design-system/MASTER.md`
section 16 documents the shipped primitives, tokens and usage rules.

**Motion** extends the existing 120/180/240ms system: persistent header, press/hover feedback, the
existing active-nav styling, the event-marker glide, counter flash and disclosure fades, all collapsing
to instant under `prefers-reduced-motion` (the global rule and the landing `useReducedMotion`).

## Verification

- `npm run build` (tsc + vite): pass.
- `npm test`: 160/160 pass.
- `npx tsc --noEmit`: pass.
- `scripts/design_check.py`: PASS (tokens parity, WCAG).
- `frontend/scripts/gate-release.sh`: **all 7 steps PASS**, including axe 0 (`a11y-check`), the 64-case
  overflow matrix at 0 (`responsive-harness`), and the new `design-consistency-harness` (41/41).
- Clean checkout: copied the repo to `/tmp/clean-checkout`, ran exactly the three rendered commands;
  the stack came up — API health `ok`, Kafka broker reachable, replay artifacts published
  (`evidence/design-consistency/clean-checkout-setup.log`), then `--down`.
- Lighthouse (built bundle of `6de9e01`): landing + playground, mobile perf **99**, mobile a11y **100**,
  desktop perf **100**, desktop a11y **100**. Raw JSON in evidence.
- Contact sheets captured from a preview of `6de9e01`; the workspace panel asserts the portable `.venv`
  commands (capture fails on `capy/work` or `/home/`). Light vs dark sheets: mean luminance 172.4 vs
  31.3, 68.4% differing pixels (bar: >25%) — the dark sheet is a real theme (`theme-and-lighthouse.md`).

### Bounding-box parity (1440×900 light; identical at 390 and in dark)

| Route | header | logo | title | button | icon btn | gutter | panel pad |
|---|---|---|---|---|---|---|---|
| landing | 64 | 28×28 | 47.2 (hero) | 36 | 36×36 | 32 | — |
| playground | 64 | 28×28 | 24 | 36 | 36×36 | 32 | 16 |
| checker | 64 | 28×28 | 24 | 36 | 36×36 | 32 | 16 |
| replay | 64 | 28×28 | 24 | 36 | 36×36 | 32 | 16 |
| workspace | 64 | 28×28 | 24 | 36 | 36×36 | 32 | 16 |

## Evidence (`evidence/design-consistency/`)

`before/` (live-build defect captures), `after-landing-degraded.png`, `after-sidebar.png`,
`contact-light-1440.png`, `contact-dark-1440.png`, `contact-light-390.png`,
`design-consistency.json` (assertions + tables), `before-after.md`, `leakage-audit.md`,
`clean-checkout-setup.log`, `session-light.webm` (60.8s continuous, visible cursor), plus the gate logs.
Harnesses: `frontend/scripts/design-consistency-harness.mjs` (wired into `gate-release.sh`),
`design-contact-sheet.mjs`, `design-recording.mjs`.

## Deliberately left alone / not converged

- The landing hero keeps its larger clamp title (Persuade mode); app-route titles are the 24px step.
  This is the one intentional type-hierarchy exception and is documented in MASTER.md §16.1.
- No backend, dependency, icon pack, CSS framework or animation library was added. No deploy, no merge.
- Nothing outstanding. The recording was regenerated light→dark from the final build.
