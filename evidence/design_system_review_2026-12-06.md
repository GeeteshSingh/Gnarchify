# Design system review — self-review of PR #1 — 2026-12-06

Reviewer: GNAR-7 (author of the artefact; **not** an independent review). Rules that apply:
`docs/MASTER_SPEC.md` §8 ("if independent reviewers are unavailable, record single-agent review
and do not claim independent review").

Subject: branch `GNAR-7-design-system`, head `f2b4c730816783161ed8b411866ae03837b96a8e`,
PR `GeeteshSingh/Gnarchify#1` (open, base `main`, mergeable). Local HEAD equals the PR head
(`git rev-parse HEAD` == PR `headRefOid`), working tree clean at review start.

Host: opstree-Latitude-3410 (Linux x86_64), Python 3.12.3, Google Chrome 154.0.8037.57. Offline.

## 1. Commands run and their output

### 1.1 Token build and verification

```
$ python3 scripts/build_tokens.py --check
tokens.css and style-tile.html match tokens.json (5023ec5df4f2)

$ python3 scripts/design_check.py ; echo $?
0
```

The full report is `evidence/design_system_2026-12-06.md`; it prints 146 tokens with parity in
both directions (0 missing from CSS, 0 extra in CSS, 0 value mismatches), 21 text pairs and 16
non-text pairs all above their WCAG 2.2 AA thresholds, and a categorical-ramp minimum of
CIEDE2000 20.1 normal / 12.3 protanopia / 13.7 deuteranopia / 8.9 tritanopia.

### 1.2 Brief coverage in `design-system/MASTER.md`

A script matched 37 requirements from the brief against the file by pattern. Result:

```
brief items checked: 37  missing: []
```

Covered: identity statement; palette with per-colour meaning; type scale with size/weight/
line-height; system font stack; spacing scale; radii; elevation; borders; density rules;
iconography rule; the six semantic states with fg/bg/border + text label; never-colour-alone;
chart per question; axis and gridline treatment; colour-blind-safe ramp; thresholds and
annotations; chartjunk ban; four non-data chart states; the three visual registers; confidence
discipline; Overview / Source Inspector / Alerts IA with grid and above-the-fold statement;
motion with durations and easings; `prefers-reduced-motion`; measured contrast; focus order;
keyboard paths; chart text alternatives; hit targets; responsive layout; no horizontal scroll;
the frontend notes at the end; the skill-generated-versus-overridden table.

### 1.3 Numbers quoted in the document versus measured numbers

Seven headline ratios quoted in MASTER.md §9.1 were parsed and compared with the freshly computed
values: **0 mismatches**. The six state-chip ratios were checked the same way: match
(healthy 8.42, degraded 8.68, stale 8.04, replaying 8.08, failed 6.95, unknown 10.80).

### 1.4 Token references inside MASTER.md

75 distinct dotted token references were extracted; 20 do not resolve to a token path:

```
color.ink  color.rule  color.surface  ink.disabled  ink.primary  ink.secondary  ink.tertiary
rule.control  rule.hairline  rule.strong  rule.subtle  selection.rule  series.1  state.bg
state.border  state.degraded  state.failed.border  state.failed.fg  state.fg  surface.panel
surface.raised  surface.sunken
```

Two of these (`color.ink`, `color.rule`, `color.surface`) are legitimate group references; the
rest are shorthand for `color.…` paths. See finding F1.

### 1.5 External requests

```
$ grep -nE 'https?://|@import|src=|url\(' design-system/style-tile.html
(no matches)
```

The style tile makes no network request: no webfonts, no images, no stylesheet links, no `@import`.
The only URL anywhere in the delivery is the DTCG schema identifier string inside `tokens.json`
(never fetched) and Google Fonts URLs quoted *as text* in `evidence/design_system_skill_raw_2026-12-06.md`
to document what was rejected.

### 1.6 Structural accessibility audit of the style tile

Script (`html.parser`, exact source, no rendering), output:

```
html lang present: True
h1 count: 1 | heading sequence: h1 h2 h2 h2 h2 h2 h3 h2 h3 h3 h3 h2
heading level skips: []
svg total: 19 | svg lacking aria-hidden or role=img+aria-label: 0
buttons: 1 | accessible name from content: ['Pause']
tables: 2 | positive tabindex: []
'outline: none' occurrences: 0
landmarks present: ['<header', '<nav', '<footer']
literal px font-sizes outside the token scale: ['10', '11', '12']
```

Interpretation: one `h1`, no skipped heading levels, all 19 inline SVGs carry either
`aria-hidden="true"` (decorative arrows and glyphs) or `role="img"` + `aria-label` (charts and
pulse strips), no positive `tabindex`, no `outline: none`. See findings F3, F4, F5.

### 1.7 Rendered geometry and layout (headless Chrome, computed styles read back from the DOM)

```
state chips 24px (large 32px) · source rows 28px (32px in the miniature) · panel border 1px #242B2E
panel radius 4px · panel box-shadow none · score bar 10 segments, 6 filled for 0.62
chart plot 180px · banner 32px · header 48px · nav 216px
horizontal overflow 0 at 1440 / 1024 / 768 / 500 px · source table fills its panel exactly at each width
```

Raw values and the responsive measurements: `evidence/design_system_2026-12-06.md` §4.

### 1.8 Repository hygiene

- Files added by the branch: `design-system/{MASTER.md,tokens.json,tokens.css,style-tile.html}`,
  `scripts/{build_tokens.py,design_check.py}`, `evidence/design_system_*` (4 files).
  Files modified: `docs/BACKLOG.md`, `docs/EVIDENCE.md`, `STATUS.md`.
- No application code, no `package.json`, no lockfile, no dependency, no test fixture change.
- No secret, token, credential or personal path in the diff.
- `docs/BACKLOG.md`: `V1-16a` DONE with its evidence pointer; `V1-16` narrowed to the dashboard
  implementation and still BLOCKED. `docs/EVIDENCE.md` and `STATUS.md` updated in the same commit.

## 2. Findings

**F1 — MINOR (documentation).** 18 shorthand token references in MASTER.md (`ink.disabled`,
`rule.control`, `state.failed.fg`, `surface.panel`, `selection.rule`, `series.1`, …) do not resolve
to a token path in `tokens.json`. The names in `tokens.json` and `tokens.css` agree with each other
(that check passes); this is a documentation clarity defect only — an implementer grepping
`ink.disabled` finds nothing. Fix is mechanical: prefix each with `color.` (18 substitutions).

**F2 — MINOR (specification ambiguity).** Uppercase label tracking has three values in the
document: the `font.size.micro` row assigns +0.06em to "chip labels" (§4.2), §13.1 assigns the
state chip +0.02em, §7.3 assigns the workload badge +0.06em, and the style tile renders the
workload badge with `letter-spacing: 0`. One convention should be stated once. Fix: §4.2 gains one
sentence ("state chip labels +0.02em; micro column heads and the workload badge +0.06em") and the
tile drops its inline `letter-spacing: 0`.

**F3 — MINOR (style tile).** The miniature Overview uses literal `10px` and `12px` font sizes that
do not exist in the token scale (smallest token is `font.size.micro` = 11px), plus a literal 140px
max-width for the identifier column. This is a deliberate compression to fit a 1190px sample frame,
but nothing in the tile says so, and §15.2.8 forbids local overrides in the product. Fix: caption
the miniature as a compressed sample, or raise the two sizes to 11px.

**F4 — MINOR (style tile).** No `<main>` landmark: the page has `header`, `nav` and `footer` only.
MASTER.md §9.2 lists "skip link → banner → header → nav → main" in the focus order but never states
the landmark requirement explicitly. Fix: wrap the page body in `<main>` and add "one `<main>`
landmark per screen" to §9.2.

**F5 — MINOR (style tile, dead affordances).** Six in-page links point at fragments that do not
exist — `#overview`, `#inspector`, `#alerts` (×2), `#chart-data`, `#deg`, `#retry` — and the page
has no `id` attribute at all. `Show data table` and `Retry` are the two that matter: MASTER.md
§9.4 requires a real data table as the chart's text alternative, and the tile demonstrates the
affordance without the artefact. Fix: give the three screens ids, and either add the small
`<details>` data table the spec describes or mark the two controls as illustrative.

**F6 — INFO (not a defect).** The tile's workload badges are correctly achromatic
(`border: 1px var(--color-rule-strong)`, transparent fill, inherited `ink.primary` text, 15.25:1)
and carry no state class, so the "verdict is not a state" rule survives the simplest way to get it
wrong. Recorded because it is the rule most likely to be broken in Phase D.

## 3. Limitations of this review

- **Single-agent.** The author reviewed the author's work. There is no independent review; treat
  every "pass" above as a self-check, and F1–F5 as the defects a self-review can see rather than a
  complete defect list.
- **No automated accessibility tooling.** No axe-core, Lighthouse, pa11y or screen reader is
  available offline on this device. The audit in §1.6 is a static structural check (landmarks,
  headings, ARIA on SVG, tabindex, focus styles, target sizes are specified but not measured in a
  running page), plus the computed-contrast measurements. WCAG conformance is **not certified**.
- **No subjective visual verification by me.** The screenshots were rendered by a real browser and
  verified by reading computed geometry back out of the DOM, but I cannot view images through my
  own image reads on this device. Composition, rhythm and "does it look like a premium
  observability product" remain a human judgement; the renders are at
  `~/.capy/drive/captain-gnarch/renders/GNAR-7/` for that.
- **Static page, not the product.** Nothing here exercises a focus trap, a live region, a virtual
  table, 200% zoom with real data, or cross-browser font metrics. Those are Phase D gates.
- **Contrast pairs are the ones the design uses.** A pair that no component currently uses is not
  asserted; a new colour pairing in Phase D must be added to `scripts/design_check.py` and measured.

## 4. Verdict

The branch satisfies the brief: every required section exists, every quoted number is the measured
number, tokens are in parity both ways, the page is self-contained, and the rendered layout holds at
four widths with zero horizontal overflow. It is **not** ready to be called final without F1–F5
addressed, and it is not independently reviewed. Recommend: apply F1–F5 as one `V1-16a: review
fixes` commit, then merge only on the person's explicit instruction.
