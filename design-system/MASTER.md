# LiveLens design system — "Instrument Slate"

Status: authoritative for the V1 frontend. Written once, before any frontend code exists.
Owner: GNAR-7 (Design Lead). Consumers: Phase D frontend, V2 hardening, V3 polish.
Sources of truth in this repository: this file, `design-system/tokens.json` (DTCG),
`design-system/tokens.css` (generated from the JSON by `scripts/build_tokens.py`),
`design-system/style-tile.html` (rendered proof), `docs/MASTER_SPEC.md` (product authority,
which wins over this file if they ever disagree — log the contradiction in
`docs/CONTRADICTIONS.md`).

Measured numbers in this document come from `python3 scripts/design_check.py`; the run is
stored at `evidence/design_system_2026-12-06.md`. Nothing here is asserted without a measurement.

---

## 0. How to read this document

Sections 1–6 define the visual system. Section 7 defines the one thing that makes this product
different from every other dashboard and is not negotiable. Sections 8–13 define data
visualisation, accessibility, motion, responsiveness, screens and components. Section 14 is the
frontend contract: the invariants, and exactly where the generative skill's output was overridden.

If an implementation question is not answered here, the answer is the option with fewer
decorations, fewer hues, less motion, and the table instead of the card.

---

## 0.1 Revision — approved porcelain/graphite direction (2026-12-06)

This revision replaces the original single-theme "Instrument Slate" palette with the
founder-approved semantic palette and adds a second appearance. The invariants in §7 and §15.2 are
unchanged: colour still means something, states are still word + glyph + colour, and no component
carries a literal colour.

- **Two appearances from one source.** Every colour token in `design-system/tokens.json` holds a
  light and a dark value. `scripts/build_tokens.py` emits light on `:root`, dark under
  `prefers-color-scheme` and under `[data-theme="dark"]`, and light again under `[data-theme="light"]`
  so an explicit choice beats the OS. ADR-004 records why this was allowed to change.
- **Surfaces are flat.** Panels are fills with a 14px radius and no border; separation comes from the
  canvas colour and, where structure needs it, `color.rule.hairline`. No gradients, glow or glass.
- **Accent.** `color.focus.ring` is the only interactive accent (blue). It is used for focus,
  selected navigation and links — never for state.
- **Type.** The native system stack carries all text and figures with tabular numerals; the mono
  stack is reserved for hashes and raw offsets.
- **Measured values.** `scripts/design_check.py` now validates both appearances and prints a
  contrast table and a CVD analysis for each. Light: body text 15.46:1 on canvas, tertiary 5.54:1 on
  panel, every state chip >= 4.5:1 on its own fill, category ramp minimum CIEDE2000 14.2. Dark: body
  16.44:1, tertiary 6.41:1, ramp minimum 8.9. Any pair that fails stops the check.

## 1. Identity

**Instrument Slate.** The product is a lit instrument panel in a dark room: graphite surfaces
separated by 1px hairlines, no shadows, no gradients, no glass. Words are set in the host
system's UI face; every number, code, identifier and timestamp is set in the host's monospace
face with tabular figures, so a column of values aligns on the digit and a change of magnitude
is visible as width. Colour is never decoration: **every hue in this product is a claim** —
operational state, threshold, or series identity. Interaction chrome (focus, selection, hover,
links, buttons) is achromatic, so a user learns in the first minute that "colour here means
something".

The look is deliberately closer to a lab chart recorder than to a SaaS marketing site: hairline
rules instead of cards floating on shadows, a pulse strip instead of a glowing line, a verdict
badge with a segmented score instead of a gauge. Density is the feature. A screen earns its
space by answering a question; anything that does not answer a question is removed rather than
styled.

What this identity refuses, explicitly:

| Refused | Why |
|---|---|
| Purple/indigo gradient hero, mesh gradients | Marketing furniture; this is a product screen |
| Glassmorphism, backdrop blur, translucent panels | Declared a design anti-pattern by the vetted skill; hurts text contrast |
| Emoji as icons | Unstable across platforms, not themeable, reads as informal |
| Large corner radii (12–16px) and pill everything | Softening the frame of a measurement implies the measurement is also soft |
| Drop shadows on panels | Shadows encode depth without meaning; a hairline encodes structure |
| Hover lifts, scale transforms, card parallax | Motion that shifts layout makes dense tables unreadable |
| KPI cards that hold one number and one icon | A number without a target, a delta and a trend is decoration |
| Confidence as a percentage, probability or gauge | Calibration is not demonstrated (see §7.4); a percentage asserts precision we do not have |

---

## 2. Principles

1. **Evidence before conclusion.** The UI always shows what was observed before it shows what
   was inferred, and the inferred thing is labelled as an inference.
2. **One question per panel.** A panel's title is the question it answers ("Freshness by
   source"), never "Overview" or "Statistics".
3. **State is a word, a shape and a colour, in that order.** Remove any one and the state is
   still readable.
4. **Numbers are monospaced, right-aligned, and never invented.** A value the system does not
   have renders as `—`, never `0`.
5. **Nothing is animated that answers a question.** Motion exists only to preserve context when
   something appears or disappears.

---

## 3. Colour

Three families, with disjoint jobs:

- **Graphite** (surfaces, ink, rules): structure. 146 tokens in total; the family is defined in
  `design-system/tokens.json` under `color.surface`, `color.ink`, `color.rule`.
- **State** (six hues): an assertion about the pipeline right now. Never used for a button, a
  link, a chart series or a highlight.
- **Series** (six hues plus a five-step sequential ramp): identity of a series inside a chart
  only. Never used outside a chart, never for chrome.

### 3.1 Surfaces — depth by step, not by shadow

| Token | Value | Meaning |
|---|---|---|
| `color.surface.canvas` | `#0C0F10` | The room. Everything sits on it. |
| `color.surface.panel` | `#121618` | A surface that holds one question. 1.06:1 against canvas, so the boundary is drawn by `color.rule.hairline`, not by luminance. |
| `color.surface.raised` | `#171C1F` | The row under the pointer, the selected nav item, a sticky table header. |
| `color.surface.sunken` | `#090B0C` | Inset wells: raw payloads, offsets, code, JSON. |
| `color.surface.overlay` | `#13181A` | Menus, dialogs, hover cards. Opaque. Never translucent. |

The step from canvas to panel is intentionally almost invisible (1.06:1): the hairline does the
structural work, which keeps a wall of panels from looking like a grid of floating cards.

### 3.2 Ink

| Token | Value | Contrast on panel | Use |
|---|---|---|---|
| `color.ink.primary` | `#E6ECEE` | 15.25:1 | Body text, values, headings |
| `color.ink.secondary` | `#AAB6BB` | 8.77:1 | Labels, table headers, secondary values |
| `color.ink.tertiary` | `#84939A` | 5.74:1 | Axis ticks, timestamps, captions — still AA |
| `color.ink.disabled` | `#6B787E` | 4.00:1 | Inactive controls only (WCAG-exempt); **never enabled text** |
| `color.ink.inverse` | `#0C0F10` | — | Text on an inverted fill |

### 3.3 Rules and focus

| Token | Value | Use |
|---|---|---|
| `color.rule.subtle` `#1B2124` | separation inside a dense table | decorative |
| `color.rule.hairline` `#242B2E` | panel and table borders, 1px always | structure |
| `color.rule.strong` `#333C40` | dialog and empty-state borders | structure |
| `color.rule.control` `#5A666C` | unfocused input/checkbox boundary — 3.08:1 on panel, so the control is identifiable without relying on its fill (WCAG 1.4.11) | control |
| `color.focus.ring` `#E6ECEE` + `color.focus.offset` `#0C0F10` | 2px ring, 2px gap | focus |

Focus is achromatic by design: a white 2px ring inside a 2px canvas-coloured gap is visible on
every surface in the system (16.12:1 on canvas, 15.25:1 on panel) and cannot be confused with a
state colour.

### 3.4 Operational states — semantic tokens

Each state has a foreground (text and glyph), a background (chip fill), a border, a **text
label** used verbatim in the UI, and a **glyph shape**. Colour is the third channel, never the
first. All ratios below are measured.

| State | Label | Glyph (10px SVG) | `fg` | `bg` | `border` | fg on bg | border on panel | Asserts |
|---|---|---|---|---|---|---|---|---|
| healthy | `HEALTHY` | filled circle | `#5FD08A` | `#10241C` | `#3E8A5C` | 8.42:1 | 4.33:1 | Delivered inside its freshness and error budgets over a completed window. Not "no alert fired". |
| degraded | `DEGRADED` | filled triangle | `#F2B53D` | `#2A2109` | `#997213` | 8.68:1 | 4.14:1 | Delivering, but at least one budget is breached: p95 lag, quarantine rate, or error rate. A person can name the threshold. |
| stale | `STALE` | hollow square, dashed stroke | `#A3B4BC` | `#161C1F` | `#57656B` | 8.04:1 | 3.02:1 | No data inside the freshness budget. Last known values stay visible at `opacity.stale` (0.55) with their age. Stale is not failed. |
| replaying | `REPLAYING` | arc with arrowhead | `#7FB2FF` | `#0F1A2B` | `#45709F` | 8.08:1 | 3.53:1 | Bytes come from a recorded run. Freshness is computed against the recording's clock. Always accompanied by the replay banner. |
| failed | `FAILED` | filled X | `#FF7A76` | `#2A1213` | `#A84345` | 6.95:1 | 3.08:1 | Not delivering: adapter, broker or sink error. |
| unknown | `UNKNOWN` | hollow circle, dotted stroke | `#C6D0D4` | `#191D20` | `#5A666C` | 10.80:1 | 3.08:1 | Not enough observation to make a claim (startup, idle, unconfirmed classification). Confidence is `n/a`, never `0.5`. |

Rules:

- The label is always present at ≥11px and always one of the six words. No synonyms ("OK",
  "warn", "down", "live") appear anywhere in the UI.
- The glyph is drawn as inline SVG with `currentColor`; it is `aria-hidden` because the label
  carries the state.
- A state never fills a large area. Chips are ≤24px tall; a row stripe is 2px on the left edge;
  a chart marks state with a band, never with a background wash.
- Only one state colour may appear in a 24px neighbourhood besides neutral chrome.
- When two conflicting observations exist (a source is `failed` while its workload verdict is
  `STREAMING`), show both, in their own registers, and do not reconcile them into a third colour.

### 3.5 Chart palette

Six series hues and a five-step sequential ramp. Every series colour measured against
`color.surface.panel`: 11.28, 6.06, 6.59, 10.65, 4.95, 5.70 — all above the 3:1 non-text floor.

| Token | Value | Name |
|---|---|---|
| `color.chart.series.1` | `#B7CFE0` | steel blue |
| `color.chart.series.2` | `#C28A3C` | ochre |
| `color.chart.series.3` | `#4DAC8D` | teal |
| `color.chart.series.4` | `#D7C931` | olive yellow |
| `color.chart.series.5` | `#C4659F` | magenta |
| `color.chart.series.6` | `#9383E1` | periwinkle |
| `color.chart.seq.1`–`.5` | `#0F2A26` → `#4FC69B` | density/heat, five steps |

Measured separation of the six series: minimum pairwise CIEDE2000 is **20.1** under normal
vision and **8.9** under simulated tritanopia (12.3 protanopia, 13.7 deuteranopia). A DE00 of
9 is "distinguishable, not comfortable", so the redundancy rule in §8.4 is mandatory: every
series carries a text label, a marker shape and a dash pattern. Assign series in order 1…6, never
by rank, so a series keeps its hue across every chart on a screen.

Forbidden: pie, donut, gauge, 3D, dual y-axis, rainbow ramps, gradient fills, glow on new
points, colour used for emphasis inside a table.

---

## 4. Typography

### 4.1 Stacks — self-hosted by being system fonts

No webfont is downloaded. The vetted skill's pairing (Fira Code + Fira Sans) and its every
alternative are Google Fonts CDN links, which would send the visitor's IP to a third party and
break the product's no-external-transmission constraint. The system stack is faster, infinitely
cached, and renders numerics with native hinting.

```
--font-family-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text",
                    "Segoe UI", "Noto Sans", Roboto, "Helvetica Neue", Arial, sans-serif;
--font-family-mono: ui-monospace, "SFMono-Regular", "SF Mono", "Cascadia Mono", "Roboto Mono",
                    "DejaVu Sans Mono", "Liberation Mono", Menlo, Consolas, monospace;
--font-feature-tabular: "tnum" 1, "lnum" 1, "zero" 1;
```

**The rule that defines the type system: words are sans, numbers are mono.** Mono is used for
values, units, durations, timestamps, event and source identifiers, offsets, hashes, reason
codes, confidence scores, and transport/workload codes. Sans is used for sentences, labels,
titles and button text. A single string that mixes both (e.g. "3 sources degraded") sets the
words in sans and the numeral in mono at the same size and weight.

`font-variant-numeric: tabular-nums` (or `--font-feature.tabular`) is set on every number, so
columns align and a changing digit count does not shift layout.

### 4.2 Scale

| Token | Size / line-height | Weight | Tracking | Use |
|---|---|---|---|---|
| `font.size.micro` | 11 / 14 | 500 | +0.06em, uppercase | Column headers, axis ticks, unit suffixes |
| `font.size.caption` | 12 / 16 | 400 | 0 | Timestamps, helper text, panel meta |
| `font.size.ui` | 13 / 18 | 400 (500 for column heads) | 0 | Dense table cells, chips, secondary UI |
| `font.size.body` | 14 / 20 | 400 | 0 | Default text |
| `font.size.body-lg` | 15 / 22 | 400 | 0 | Inspector prose, explanations |
| `font.size.title-sm` | 16 / 22 | 600 | −0.01em | Panel titles, section headers |
| `font.size.title` | 20 / 26 | 600 | −0.01em | Screen `h1`, source name |
| `font.size.title-lg` | 24 / 30 | 600 | −0.01em | Source Inspector subject |
| `font.size.metric` | 28 / 32 | 600, mono | −0.01em | Metric values |
| `font.size.metric-lg` | 36 / 40 | 600, mono | −0.01em | At most one per screen: the verdict number |

Weights are 400 / 500 / 600 / 700 only. There is no 300: hairline weights disappear on a dark
surface and fail in glare.

Casing: sentence case for every title, label and sentence. Uppercase is reserved for the six
state labels, the six transport codes, the four workload labels, and `micro` column headers
(where the tracking compensates). Never uppercase a sentence.

The tracking that goes with those uppercase forms is fixed once, here, and nowhere else:

| Uppercase form | Token | Value |
|---|---|---|
| Operational state chip label | `font.letter-spacing.chip` | 0.02em |
| Transport mechanism code (mono) | `font.letter-spacing.code` | 0.04em |
| Workload verdict badge, column heads, micro labels | `font.letter-spacing.label` | 0.06em |
| The 11px compact verdict badge inside a table row | `font.letter-spacing.chip` | 0.02em (0.06em at 11px collides with the chip edge) |
| Prose, values, table cells | `font.letter-spacing.normal` | 0 |

Numerals in tables are right-aligned; units live in the column header (`P95 LAG (MS)`) or in a
`caption` suffix, never repeated inside every cell.

---

## 5. Space, radius, border, elevation

**Space scale** (4px base with 2px and 6px steps):
`0 · 2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64` px.
Density rule: inside a data region use the small end (2–8); between regions use 12–24; a screen's
page gutter is 24. Nothing in a data region is spaced at 32 or above.

**Radii:** 2px (chips, swatches, segments) · 3px (buttons, inputs) · 4px (panels, tables) · 6px
(dialogs) · `pill` (only the status dot). Nothing above 6px exists.

**Borders:** 1px hairline everywhere; 2px for a selected-left rule and the focus ring; a state
chip's stale border is 1px dashed and unknown is 1px dotted (shape redundancy for the chip when
colour is unavailable); 1px dashed also marks a threshold line.

**Elevation:** two levels. `elevation.flat` (none) for panels — they are separated by hairlines.
`elevation.overlay` (`0 16px 40px rgba(0,0,0,0.55)`) plus the `rgba(6,8,9,0.72)` scrim for menus
and dialogs. That is the only shadow in the product; a panel never casts one.

---

## 6. Density rules for data-dense screens

- **Row heights:** 28px default (`size.row-sm`, a single line of 13px text), 32px when a row
  carries a chip cluster, 40px when it carries an inline chart. Never above 40.
- **Cell padding:** 12px inline, 6px block. Text 13px (`font.size.ui`), single line; long
  identifiers truncate with a middle ellipsis and a `title` attribute, and the full value is
  readable in the Inspector.
- **Panel header:** 36px, 11px uppercase title with +0.06em tracking, optional right-aligned meta
  in 11px mono. No subtitle line, no icon, no "…" menu unless it holds more than two actions.
- **Panel body padding:** 16px. A panel that holds a table sets body padding to 0 and lets rows
  bleed to the border.
- **Chart padding:** 16px top and right, 24px left for the y-axis labels, 20px bottom for the
  time axis.
- **Column count:** a table holds at most 7 columns; more means a detail panel, not a wider table.
- **Gridlines:** at most 4 horizontal gridlines per chart.
- **Empty space budget:** a panel must fill ≥70% of its own area with data or an explicit state.
  A panel whose content is "—" alone is a bug: it should not have been rendered.
- **Number of panels above the fold at 1440×900:** the verdict strip, four metric cells, the
  source table and the alert list. Charts sit below the fold and are entered by scrolling, not
  by collapsing the table.

---

## 7. The product's core distinction, expressed visually

Three facts about a source are kept in three visual registers and are never merged into one
composite "health score". They are produced by separate modules
(`src/livelens/detect/transport.py`, the arrival observations, `src/livelens/detect/workload.py`)
and they answer different questions.

```mermaid
flowchart LR
  A["Transport<br/>HOW bytes arrive"] -->|"neutral pipe chip<br/>SSE · WEBSOCKET · HTTP_POLL · FILE_TAIL · FILE_STATIC · UNKNOWN"| B["Arrival observations<br/>WHEN and HOW OFTEN<br/>pulse strip, inter-arrival, duty cycle"]
  B --> C["Workload verdict<br/>HOW work is delivered<br/>STREAMING · MICRO_BATCH · BATCH · UNKNOWN<br/>+ uncalibrated score"]
  A -. "never an input" .-> C
```

The dotted line is the architecture claim, and the UI makes it visible: the workload register
never receives transport, so the transport chip is never adjacent to, coloured by, or derived
from the verdict. Reading order is always transport → arrival evidence → workload verdict,
separated by hairline dividers in tables and by a 24px gap in panels.

### 7.1 Register 1 — Transport (neutral, not a judgement)

A **pipe chip**: 24px tall, `radius.chip`, `color.rule.hairline` border, `color.surface.raised`
fill, 11px mono uppercase code, 12px direction glyph on the left (`▸` push/stream, `↻` poll,
`▣` file). It carries no state colour and no confidence, ever. It is a statement about bytes on
the wire, so it is styled as a mechanism, not a verdict.

Codes, verbatim: `SSE`, `WEBSOCKET`, `HTTP_POLL`, `FILE_TAIL`, `FILE_STATIC`, `UNKNOWN`.

### 7.2 Register 2 — Observed arrival pattern (the evidence)

A **pulse strip**: a 24px-tall row of 1px bars, one per bucket (1s live, 1m for windows),
bar height proportional to the bucket count, `color.ink.secondary`; empty buckets render as a
1px dot at the baseline in `color.rule.subtle` so a gap is visible as a gap. No smoothing, no
area fill, no animation: arrival is discrete and the drawing says so.

Beside it, three mono figures with micro labels: `MED INTER-ARRIVAL`, `DUTY`, `BURSTS (5 MIN)`.
These are observations and are set in neutral ink — never in a state colour, because nothing has
been concluded yet. Show `—` when a figure has fewer than 3 samples.

### 7.3 Register 3 — Inferred workload (the conclusion)

A **verdict badge**, the only element on the screen that is allowed to state a conclusion:

```
[ STREAMING ]  score 0.62 · uncalibrated
               held 4m 12s · 3/4 confirm ticks
```

- Label: 13px sans, weight 600, `font.letter-spacing.label` (+0.06em), uppercase, one of
  `STREAMING`, `MICRO_BATCH`, `BATCH`, `UNKNOWN`. The 11px compact variant used inside a table row
  keeps the `font.letter-spacing.chip` (+0.02em) tracking, because 0.06em at 11px collides with the
  chip edge.
- Badge: `color.surface.raised` fill, `color.rule.strong` border, 3px radius, achromatic —
  because the label is a conclusion, not a state; states describe delivery health and are a
  different register. (Do not paint the workload badge with a state colour.)
- Score: 12px mono, `score 0.62` — two decimals, always with the word **uncalibrated** in the
  same line at `color.ink.tertiary`. A segmented bar of ten 6×4px segments follows: filled
  segments `color.ink.primary`, empty `color.rule.hairline`, filled = round(score × 10).
- Provenance line in 11px `color.ink.tertiary`: how long the verdict has held, and the confirm
  tick count against the hysteresis requirement.
- `UNKNOWN` renders its score as `score n/a — insufficient evidence`. The detector's placeholder
  0.5 is never displayed, because showing 0.50 asserts "maximum uncertainty" where the truth is
  "no claim".

### 7.4 Confidence discipline (hard rules)

| Rule | Reason |
|---|---|
| Never a percentage | A percentage implies a calibrated probability |
| Never a probability word ("likely", "probably", "80% sure", "confidence: high") | Calibration is not demonstrated; ECE on held-out data is 0.316 raw and the post-calibration 0.000 is trivial because the held-out set contains zero errors (`docs/EVIDENCE.md`) |
| Never a gauge, needle, dial or traffic light for confidence | Suggests a threshold that does not exist |
| Two decimals, no trailing precision | The score is a heuristic ranking, not a measurement |
| Always accompanied by the word "uncalibrated" | A reader must not be able to quote the number without its caveat |
| Manual overrides are shown with actor and reason, labelled `OVERRIDE`, and never replace the automatic verdict text | The automatic classification keeps running in shadow; the UI must show both |
| Charts of confidence use the 0–1 axis with the label "score (uncalibrated)" and no percentage ticks | Same reason |

---

## 8. Data visualisation rules

### 8.1 Chart per question

| Question the reader has | Mark | Notes |
|---|---|---|
| "Is it inside budget right now?" | Metric cell: value + delta + target line; Bullet bar for lag vs SLO | No gauge, no dial |
| "How did it move over the window?" | Line, 1.5px, `series.1`; area fill at `opacity.fill` only when there is one series | Step-after for counters and label states |
| "When do events actually arrive?" | Pulse strip (§7.2) or a density raster | Never a smoothed line: arrival is discrete |
| "Which sources dominate the volume?" | Horizontal bar, sorted descending, count and share at the bar end | Max 6 bars + "other" |
| "Why did events fail?" | Stacked horizontal bar by reason code, ≤5 codes + "other", each segment labelled | Reason codes are mono |
| "Is the verdict stable?" | State band: an 8px strip segmented by workload label over the window, with override ticks above | One band per source |
| "What changed?" | Annotation rail under the time axis: 1px vertical rules with 11px labels | Max 3 visible annotations, rest collapse into `+N` |
| "What is the lag distribution?" | Horizontal box or p50/p95/p99 band | Never a violin plot in V1 |
| "Where is the data now?" | Offsets table, not a chart | A number that is read, not scanned |

### 8.2 Axes and grid

- Horizontal gridlines only, 1px `color.chart.grid`; **no vertical gridlines**.
- No axis spine except a 1px baseline in `color.rule.subtle`. No chart outer border (the panel
  provides the frame).
- Time axis: ticks every 5 minutes in full windows, 4 or fewer labels, 11px mono
  `color.ink.tertiary`, format `HH:MM` with the date in the panel meta. All timestamps UTC, with
  the local equivalent in a `title`.
- Value axis: max 4 ticks, 11px mono, unit in the axis label only (`p95 lag (ms)`).
- Line charts may start above zero **only** with an explicit `axis truncated` note in 11px next
  to the first tick; bars always start at zero.
- A chart's plot area never resizes with data (no auto-height); heights are `chart-sm` 120,
  `chart-md` 180, `chart-lg` 240.

### 8.3 Thresholds and annotations

- Threshold: 1px dashed line in the state hue of the budget it belongs to
  (`color.chart.threshold` = degraded amber for an SLO line), labelled at the right edge with the
  budget, e.g. `SLO 2.0 s`. The label is mandatory: a bare dashed line is chartjunk.
- Breach region: not a filled band. The line crossing is enough; the reader gets the fact from
  the annotation and the metric cell.
- Annotations (restart, deploy, override, label flip): 1px vertical rule in
  `color.rule.hairline` to the top of the plot, with an 11px label above the plot area.
- Never annotate more than 3 events at once; the rest are behind a `+N changes` control that
  opens the change log.

### 8.4 Series identity

- Assign `color.chart.series.1`…`color.chart.series.6` in order. A series keeps its hue across every chart on a screen.
- Every series has a direct label at the end of the line (line charts) or at the bar (bars), and
  a legend swatch + label + last value in the panel header only when direct labels do not fit.
- Dash patterns and markers are part of the identity, not decoration: series 1 solid, 2 dashed
  `4 2`, 3 dotted `1 3`, 4 dash-dot `6 2 1 2`, 5 solid with circle markers, 6 solid with square
  markers. This is what carries series identity under colour-vision deficiency (§3.5: DE00 8.9
  at the floor).
- More than 6 series: group the remainder as "other" in `color.ink.tertiary`, or split the chart.

### 8.5 Chartjunk, forbidden outright

No 3D, no pie or donut, no gradient fills, no drop shadows, no glow, no animated line drawing,
no sparkle or pulse on a new data point, no background images, no icons inside the plot area, no
legend inside the plot area, no y-axis on the right, no truncated bar baselines, no rounded bar
caps, no pictograms, no "waterfall" decorations, and no chart title inside the plot (the panel
header is the title).

### 8.6 Every chart has four non-data states

| State | Rendering | Copy |
|---|---|---|
| Loading | Keep the exact final geometry: axis rules at their final positions, a single 1px `color.rule.subtle` rule at plot mid-height. No shimmer, no spinner | `Loading window…` as visually hidden text; the panel has `aria-busy="true"` |
| Empty | The frame plus a hairline-free centred block: 24px icon slot omitted, one 13px line | `No events in the selected window.` plus the window control |
| Stale | Chart at `opacity.stale` (0.55), a 12px hatch in `color.ink` at `opacity.hatch` over the region after the last sample, caption | `stale · last sample 14 s ago` and the reason if known (`adapter disconnected`) |
| Error | No fake frame: replace plot with a 4px-left `failed` rule and inline text + a `Retry` button | `Could not load this window.` + request id in 11px mono |

The same four states apply to tables and metric cells; the metric cell's stale variant keeps the
number and appends `stale · 14 s`.

---

## 9. Accessibility (WCAG 2.2 AA, measured)

### 9.1 Contrast — measured, not asserted

Full tables in `evidence/design_system_2026-12-06.md`. Summary:

| Element | Ratio | Required |
|---|---|---|
| Body text `#E6ECEE` on panel `#121618` | **15.25:1** | 4.5 |
| Body text on canvas `#0C0F10` | **16.12:1** | 4.5 |
| Body text on raised row `#171C1F` | **14.40:1** | 4.5 |
| Secondary label on panel | **8.77:1** | 4.5 |
| Tertiary / axis text on panel | **5.74:1** | 4.5 |
| Tertiary on raised row | **5.42:1** | 4.5 |
| State text on its own chip | 6.95:1 – 10.80:1 | 4.5 |
| State text on panel | 7.19:1 – 11.59:1 | 4.5 |
| Focus ring on canvas / panel | **16.12:1** / **15.25:1** | 3.0 |
| Input boundary `#5A666C` on panel | **3.08:1** | 3.0 |
| State chip borders on panel | **3.02:1 – 4.33:1** | 3.0 |
| Chart series on panel | **4.95:1 – 11.28:1** | 3.0 |

Exempt, measured and stated honestly: `color.ink.disabled` is 4.00:1 and is used only on
inactive controls (WCAG 1.4.3/1.4.11 exempt); gridlines and hairlines are decorative and carry
no information on their own.

### 9.2 Focus

- Every focusable element shows a 2px `color.focus.ring` with a 2px offset in
  `color.focus.offset`. Never `outline: none` without this replacement.
- Focus is never obscured (2.4.11): sticky headers set `scroll-margin-top: 48px` (banner + header
  heights) on targets, and no sticky element covers more than 48px of the viewport.
- Focus order follows reading order: skip link → banner → header → nav → verdict strip → metric
  cells → source table → alerts → change log.
- Exactly one `<main>` landmark per screen, with the top rail in `<header>`, primary navigation in
  `<nav aria-label="Primary">` and the change log in `<footer>`. Table and chart regions carry an
  accessible name (`aria-labelledby` to the panel title) so a screen-reader user can jump between
  panels.

### 9.3 Keyboard

| Context | Keys |
|---|---|
| Global | `Tab`/`Shift+Tab`; skip link is the first tab stop |
| Table | Roving tabindex: `↑`/`↓` move rows, `Home`/`End` jump, `Enter` opens the Inspector, `Esc` returns focus to the row |
| Chart region | One tab stop; `←`/`→` move the cursor between buckets, read out in a live region; `P` pauses streaming; `D` toggles the data table |
| Menus / dialogs | `Esc` closes and restores focus; `Tab` is trapped inside |
| Streaming toggle | Always a real `<button>` with pressed state, never a hover-only control |

No keyboard path requires a pointer. No action is hover-only (the vetted skill's rule); every
hover affordance has a focus and a touch equivalent.

### 9.4 Charts: text alternatives

Each chart is `role="img"` with an `aria-label` that states the question, the range and the
conclusion in one sentence, e.g. *"p95 end-to-end lag, last 60 minutes: 1.8 s median, 2.4 s
maximum at 14:32, SLO 2.0 s. Two samples above the SLO."* Below it, a `<details>` element whose
summary is `Show data table` contains a real `<table>` with the bucket, the value and the
threshold flag, captioned `Lag by 5-minute bucket`. Point-by-point values are never in the
`aria-label`; the sentence is the alternative and the table is the detail.

State transitions are announced through one page-level `aria-live="polite"` region, throttled to
at most one announcement per 10 seconds, and containing only state changes
(`Source wikimedia-recentchange: DEGRADED. p95 lag 2.4 s over SLO 2.0 s.`). Streaming numbers are
**not** announced; that region is `aria-live="off"`.

### 9.5 Targets and other criteria

- Minimum hit target 24×24 CSS px (2.5.8), default 32×32, 44×44 below 768px width; 8px between
  adjacent targets.
- Icon-only controls exist only inside a row action cluster, always with `aria-label` and a
  220ms-delayed tooltip; every other control is icon + text.
- Text can be zoomed to 200% and reflowed to 320px width without horizontal scrolling (1.4.10).
- No information is conveyed by position or colour alone; every chart has a table alternative
  and every state has a word.
- Drag movements are not required anywhere (2.5.7); any drag has a button equivalent.

---

## 10. Motion

Motion is limited to four named transitions. Nothing animates a value.

| Token | Value | Used for |
|---|---|---|
| `duration.instant` | 0ms | A number changing, a state chip changing, a row's value updating |
| `duration.micro` | 120ms, `easing.standard` (0.2, 0, 0, 1) | Hover fill, border and focus changes |
| `duration.standard` | 180ms, `easing.enter` (0.16, 1, 0.3, 1) | Row expand, panel body reveal, tab underline |
| `duration.emphasis` | 240ms, `easing.enter` | Dialog and menu entrance, once |
| `duration.pulse` | 1600ms, `easing.linear`, 2 iterations max | The live/replaying dot only |

Banned: layout-shifting hovers (no `translateY`, no scale on a card or row), animated width or
height, staggered entrance of table rows, animated counters, chart line draw-on, marquee,
parallax, and any transition longer than 240ms.

### 10.1 Interaction classes (GNAR-64)

One easing family, one duration per interaction class. Curves come only from the tokens; no
component invents its own. Paint-only properties (opacity, transform) so layout geometry never moves.

| Interaction class | Duration | Easing | Where |
|---|---|---|---|
| Press / hover / focus feedback | `duration.micro` 120ms | `easing.standard` | Every button, nav item, segmented control, icon button (both themes) |
| Route content entrance | `duration.standard` 180ms | `easing.enter` | The route content container only: opacity 0→1 plus a 6px rise, replayed per navigation without remounting children |
| Active-indicator move | `duration.standard` 180ms | `easing.standard` | The rail bar and public-nav underline slide between items (a single element moved, never a blink) |
| Selection (tab / stage / preset) | `duration.standard` 180ms | `easing.standard` | In-place background/border/colour |
| Expandable section, tab panel body | `duration.standard` 180ms | `easing.enter` | `<details>` body reveal (height stays native and instant) |
| Dropdown / select change | `duration.micro` 120ms | `easing.standard` | Native select, no custom animation |
| Tooltip show/hide | `duration.micro` 120ms | `easing.standard` | The mode-basis explainer and any hover note |
| Dialog open | `duration.emphasis` 240ms | `easing.enter` | Scrim fade + panel settle; close is instant (the node unmounts) |
| Event marker / counter flash | `duration.emphasis` 240ms | `easing.enter` | Playground event land and validation result highlight |
| Scrubber handle | instant (0ms) | none | Stays a single frame under the pointer — unchanged |

The entrance never blocks interaction: the content is focusable and clickable immediately, the
keyframe only paints, and focus management runs at once.

### 10.2 Loading states (GNAR-64)

Loading chrome is earned, never decorative.

- **Deferral.** A spinner or skeleton appears only after the operation has been pending for
  150ms (`useDeferredFlag`). A fast operation (resolves under 150ms) shows nothing. No artificial
  delay is ever added to reveal a spinner.
- **Spinners** are inline, sized to their control (1em, inherits `currentColor`), and only for a
  genuinely pending, user-initiated operation. Never a full-page overlay.
- **Skeletons** are shaped like the rows they replace (same column rhythm) and are used only where
  data is fetched asynchronously: the workspace routes and the recorded-run load. They are
  first-load only — a background refresh keeps the existing content on screen and updates in place.
- **Contextual messages** ("Reading the configured sources…", "Loading and verifying replay
  artifacts…") describe the real operation and only where the wording matches it.
- **Not allowed** on the synchronous public surfaces (landing, playground, checker): those render
  from local state and must never fabricate a loading state.
- **Duplicate submission.** Any control that triggers an async operation disables/inerts itself with
  a busy state until it resolves; a single-flight guard (`createSingleFlight`, and the in-flight
  guard in `useObservation`) makes rapid repeated clicks fire exactly one request.
- **Reduced motion.** Every animation and transition above collapses to instant under
  `prefers-reduced-motion: reduce`; spinners stop rotating and skeletons become static reserved
  shapes. Behaviour is otherwise identical.

`prefers-reduced-motion: reduce` collapses every duration token to 0ms (`tokens.css` does this in
a media query), removes the pulse, and renders charts in their final state. The replay banner and
the "streaming paused" affordance remain visible: they are information, not motion. Streaming is
also pauseable by button, because motion-sensitive readers should not have to rely on a media
query alone.

---

## 11. Responsive

Desktop-first, because the product is read at a workstation; the small-screen layout must stay
functional rather than become a summary.

| Breakpoint | Width | Behaviour |
|---|---|---|
| `2xl` | ≥1440 | 12-column grid, 12px gutters, 24px page gutter, content max 1680px. Source table shows all 7 columns |
| `xl` | 1280–1439 | Same grid; chart column pair drops to one chart per row at 1280 |
| `lg` | 1024–1279 | 8-column grid; Overview metric cells become 2×2; the alert list moves below the table |
| `md` | 768–1023 | Nav becomes a 48px icon+label rail; panels single column; table drops to 5 columns (state, source, transport, verdict, freshness) |
| `sm` | <768 | Single column; nav is a sticky 44px tab bar with text labels; **tables become definition blocks** (see below); touch targets 44px |

Small-screen table transformation — no information is dropped:

```
● DEGRADED            wikimedia-recentchange      ← state chip + mono source id
▸ SSE   [MICRO_BATCH] score 0.62 · uncal           ← transport chip + verdict
▁▁▂▂▃▁▁▂▂▃▁▁  freshness 3 s   412 ev/s             ← pulse strip + two figures
```

Each block is a `<a>` to the Inspector, 88px tall, separated by hairlines; the pulse strip is
full width but height-capped at 16px. Horizontal scrolling is never permitted anywhere
(1.4.10): wide content wraps, truncates with a full value in the Inspector, or becomes a block.

---

## 12. Information architecture and layout

### 12.1 Shell

```
banner  32px  replay / stale-global / degraded-global, full width, only when true
header  48px  product mark (sans 13/600) · source count · global freshness clock (mono) · pause streaming
nav    216px  Overview · Source Inspector · Alerts (each with a count badge that is a number, not a dot)
main          max 1680px, 12-col grid, gutter 12, page gutter 24
```

The header's freshness clock is the smallest honest claim on the screen: `live · 0.4 s ago` in
mono, or `replay · recorded 2026-12-04 18:02 UTC` in the replaying hue when a replay is loaded.
The three nav items carry no nested navigation in V1: the Inspector is entered from a source row,
and an alert opens its own detail.

### 12.2 Overview — "is it healthy, what changed, what do I do"

Grid at ≥1440px: 12 columns.

| Zone | Columns × height | Content |
|---|---|---|
| A Verdict strip | 12 × 56 | State chip (the only `title`-sized chip on the screen) + one sentence: `<n> of <m> sources degraded · <k> alerts unacknowledged · since 14:02 UTC` + right-aligned primary action link (`Open the 3 degraded sources`). This strip is the answer to "is it healthy". |
| B Metric cells | 4 cells × 96 | Events/s · p95 end-to-end lag · quarantine rate · freshness age. Each: 11px uppercase label, 28px mono value, 12px delta vs previous window with direction glyph, `target < 2.0 s` caption, 24px pulse/line sparkline. |
| C Sources (three registers) | 7 × auto | The source table (§13.4). Columns: State · Source · Transport · Arrival · Workload verdict · Freshness · Events/s. 8 rows above the fold, sorted failed → degraded → stale → replaying → unknown → healthy, then by freshness age descending. |
| D Alerts | 5 × auto | Latest 5 alerts: severity chip, alert name, source in mono, age, count. |
| E Recent changes | 5 × auto | Annotation rail as a list: restart, override, config edit, label flip, with mono timestamps. Answers "what changed". |
| F Lag p95 | 12 × 180 | Full-width line chart with SLO threshold and annotations. |
| G Volume by source | 6 × 180 | Horizontal bars, top 5 + other. |
| H Quarantine by reason | 6 × 180 | Stacked horizontal bars by reason code. |

Above the fold at 1440×900: A, B and the first six rows of C. D and E sit to the right of C at
the same height. The reader answers the three questions in this order: A tells health, E tells
what changed, A's action link and D's first alert tell what to do.

No zone may be moved to make room for decoration, and no zone is collapsible in V1 (a collapsible
critical region hides state).

### 12.3 Source Inspector — "what is this source, and can I trust its label"

Grid: 7 / 5 columns of content, in this vertical order (conclusion first, mechanism last):

| Zone | Column | Content |
|---|---|---|
| Header | 12 | `title-lg` mono source id, transport pipe chip, adapter version, state chip, `last ingest 0.4 s ago` |
| A Verdict | 7 | The workload badge, enlarged: label at `title-sm`, score at `body` mono, confirm ticks, override marker if present, plus the **verdict history** state band for the last 60 minutes with override ticks |
| B Arrival evidence | 7 | Pulse strip at `chart-md` (1s buckets for 5 min; a second strip at 1m buckets for 60 min), inter-arrival histogram, and the three figures |
| C Transport | 7 | Protocol detail table: endpoint host, connect count, disconnect count, backoff state, last error code + time. Mono values. |
| D Throughput & lag | 5 | Two charts stacked: events/s, p95 lag vs SLO |
| E Data quality | 5 | Quarantine counts by reason code (table, not a chart, at ≤5 rows), top reason, DLQ link |
| F Offsets and lineage | 5 | Partition · offset · last committed · lag, in a table with mono figures |
| G Overrides | 5 | Append-only audit list: actor, reason, timestamp, automatic label in shadow |

The Inspector never shows a "health score". Health is the state chip; the label is the workload
badge; the evidence is everything below.

### 12.4 Alerts — "what fired, what changed, what do I do"

Two panes: list 5 columns, detail 7.

- List rows: severity chip, alert rule name, source in mono, `first seen 14:02 UTC`, occurrences.
  Sorted by severity then recency. Row height 40 (two-line cells).
- Detail: `h1` alert name; a 3-cell fact strip (`observed` · `threshold` · `window`) all mono;
  the evidence chart `chart-md` with the threshold line and the trigger annotation; "What
  changed" (linked transitions); "What to do" (one runbook sentence + a link); acknowledge
  control with actor and required reason (min 4 characters); related DLQ entries.
- Severity mapping: `CRITICAL` → failed hue, `WARNING` → degraded hue, `RESOLVED` → healthy hue,
  `ACKNOWLEDGED` shows the severity hue plus `ack by <actor> · 14:31 UTC` in caption. Severity
  never appears as a filled panel or a banner across the app; the global banner only exists for
  `failed`, `replaying` and `stale-global`.

---

## 13. Components (contracts)

### 13.1 State chip

Height 24 (20 in table cells) · padding 0 8 · radius 2 · fill `color.state.<state>.bg` · border 1px
`color.state.<state>.border` (dashed for stale, dotted for unknown) · glyph 10px `currentColor` · label
`font.size.ui` 500, `color.state.<state>.fg`, uppercase with `font.letter-spacing.chip` (+0.02em). Large variant for the verdict strip:
32px tall, `font.size.body` 600. `role="status"` is **not** set per chip; the page-level live
region announces transitions.

### 13.2 Transport pipe chip

24px · padding 0 8 · radius 2 · fill `color.surface.raised` · border `color.rule.hairline` · mono 11px
uppercase at `font.letter-spacing.code` (+0.04em) + the 12px direction glyph · `color.ink.secondary`. Never gains a state colour. Tooltip
carries the adapter version.

### 13.3 Workload verdict badge

As §7.3. Border `color.rule.strong`, fill `color.surface.raised`. The score bar is achromatic. Overrides add
a 2px `color.state.degraded.fg` left rule and the word `OVERRIDE` in micro, with the actor in the audit
list.

### 13.4 Table

- Header: `color.surface.raised`, 11px uppercase `color.ink.secondary`, +0.06em, 28px tall, sticky, 1px
  `color.rule.hairline` bottom.
- Row: 28px, 1px `color.rule.subtle` separator, hover `color.surface.raised`, selected `color.surface.raised` plus
  a 2px `color.selection.rule` left rule.
- Numeric cells right-aligned, mono, tabular. First text column left-aligned. No vertical
  borders. No zebra striping (the hairline is enough).
- Sort affordance is a real button in the header with `aria-sort`; the sorted column shows a
  6px triangle.
- Row actions live in a 32px cluster at the row end and appear on hover **and** focus, never
  hover-only.

### 13.5 Metric cell

96px tall, panel surface, no icon. `micro` label, `metric` value in mono, delta in `caption`
with a 8px direction glyph and `state` hue only when the delta crosses a budget, `target`
caption. Sparkline 24px tall, 1px line, no fill, no axis. Stale variant: value at
`opacity.stale`, caption `stale · 14 s`.

### 13.6 Panel

Fill `color.surface.panel`, no border, radius `radius.panel` (14), no shadow. Panel body padding is the
single shared `size.panel-pad` (24) on every route, so density matches across pages; tables run edge to
edge. One panel, one question. Panels are never nested and never have their own scrollbar. The public
`hero-demo`, playground `pg-toolbar`/`pg-visual`/`pg-stage-detail`/`pg-step`, checker `cw-col` and
`cw-notes` all use the same inner padding.

### 13.7 Banner

32px, full width, `color.state.<state>.bg` fill with `color.state.<state>.fg` text and a 1px bottom border in
`color.state.<state>.border`. One banner at a time, in priority order: failed → replaying → stale-global.
Banner text states the fact and the recording date in mono; it never offers a dismiss control
for `replaying` (the fact must stay visible).

### 13.8 Buttons and inputs

- Primary: LiveLens blue (`color.focus.ring`) fill with `color.ink.inverse` text, no separate border, 36px
  (`size.control`) tall, radius `radius.control`, 13px 650. This is the one filled chromatic button, used
  identically on public and workspace routes so they read as the same product. `primary-pill` on the
  playground transport is the same blue.
- Button geometry is shared: `.button`, `.action` and `.primary-pill` are all `size.control` (36px); the
  compact `size.control-sm` (30px) variant is for inline row actions. Below 768px every control rises to
  the 44px touch target.
- Secondary: transparent, 1px `color.rule.control`, `color.ink.secondary` text at rest, `color.ink.primary` on
  hover.
- Destructive: same shape, 1px `color.state.failed.border`, `color.state.failed.fg` text. It is never filled.
- Input: 32px, `color.surface.sunken` fill, 1px `color.rule.control`, radius 3, 14px text, placeholder in
  `color.ink.tertiary`; label is always visible above (never placeholder-only); error text
  `color.state.failed.fg` at `caption` below the field with a 16px failed glyph, and the field border
  becomes `color.state.failed.border`.
- Disabled: `color.ink.disabled` text, `color.rule.hairline` border, `opacity.disabled`, `aria-disabled`.

### 13.9 Change log entry

A row with a 12px mono timestamp, a 2px state-coloured left rule, and one sentence. 28px.

---

## 14. Content rules

- Labels are noun phrases (`Freshness by source`); actions are verbs (`Acknowledge`, `Retry`,
  `Open in Inspector`).
- No marketing copy, no taglines, no "Welcome back", no empty-state encouragement, no emoji, no
  exclamation marks. An empty state says what is absent and what makes it appear.
- No invented vocabulary: the six state labels, six transport codes and four workload labels are
  the complete set.
- Numbers: SI-prefixed where natural (`412 ev/s`, `1.8 s`, `2.4 k ev/s`), never more precision
  than the source provides, `—` for unknown, `0` only when a zero was measured.
- Timestamps: `HH:MM:SS UTC` in dense tables, `14:02 UTC` in prose, relative age (`3 s`,
  `4m 12s`) for freshness only. Never a raw epoch, never a locale-dependent format.
- Banned words in any string a user can see: "likely", "probably", "confidence: high/medium",
  "AI-powered", "smart", "seamless", "unleash", "realtime" (use "live"), "metrics dashboard".

---

## 15. The frontend contract — notes the frontend must obey

### 15.1 What the vetted skill generated, verbatim, and why the rest was overridden

The skill was run offline against the pinned install
(`.agents/skills/ui-ux-pro-max`, `d13dcbe`) and its raw output is kept at
`evidence/design_system_skill_raw_2026-12-06.md`. Two runs were made.

**Run 1, the command `docs/SKILL_VETTING.md` prescribed**
(`"observability pipeline dashboard enterprise data engineering" --design-system -p LiveLens`):
category `Analytics Dashboard`, style `Data-Dense Dashboard`, palette navy `#1E40AF` + amber
`#D97706` + background `#F8FAFC`, fonts Fira Code + Fira Sans via a Google Fonts `@import`,
and **page pattern `Enterprise Gateway`, whose section order is**
`Hero (Video/Mission) > Solutions by Industry > Solutions by Role > Client Logos > Contact Sales`,
with CTA `Contact Sales (Primary) + Login (Secondary)`.

That pattern and that palette fight a data product: a hero video, industry pages, client logos
and a sales CTA are a marketing site. The vetting note predicted exactly this
(`docs/SKILL_VETTING.md` §2, "Conflict found"). The card styling it emitted also
self-defeated — `card` and `background` were both `#F8FAFC`.

**Run 2, corrected query with explicit dials**
(`"internal operations monitoring console telemetry" --design-system --density 9 --variance 3 --motion 2`):
category `General` (the classifier does not have a real product-dashboard class; treat its
category as advisory only), style `Minimalism & Swiss Style`, and the **correct** pattern:
`App Shell (Sidebar + Filterable Data Table + Detail Panel)` with sections
`Sidebar / Top Navigation > Filter & Search Bar > KPI / Status Strip > Primary Data Table >
Detail Panel`, colour strategy `high-contrast neutral surfaces, crisp 1px borders, semantic
status badges`, and the note "optimize for scan speed, keyboard navigation and data density
rather than marketing conversion".

**Adopted verbatim from the generator** (because it is right for this product):

- The app-shell pattern from run 2: persistent sidebar + a primary data table + a detail panel.
- The data-dense posture from run 1's style row: minimal padding, grid layout, maximum data
  visibility, tooltips on hover.
- Its anti-pattern list: no emoji icons, no emoji as icon substitutes, visible focus, 4.5:1
  minimum text contrast, `prefers-reduced-motion` respected, no horizontal scroll at 375px,
  no content hidden behind fixed navbars.
- 150–300ms transitions for interface feedback (adopted as 120/180/240ms with named easings),
  and "don't animate layout-affecting properties on hover".
- Its chart guidance: streaming area charts need pause/resume and a data-table fallback; mark
  anomalies with shape and text, not colour alone; bullet charts instead of gauges for KPI vs
  target.

**Overridden, with the reason:**

| Generated | Replaced by | Why |
|---|---|---|
| Landing-page pattern `Enterprise Gateway` (hero, industry pages, logos, Contact Sales) | App shell, three screens, no marketing sections | A logged-in operations tool has no hero, no leads and no sales funnel |
| SaaS blue `#1E40AF` / `#2563EB` primary, orange `#EA580C` CTA | Achromatic chrome; chroma reserved for state and series | "Blue is primary" means nothing; in this product a hue has to be a claim |
| Background `#F8FAFC`, card `#F8FAFC` (identical) | Graphite canvas/panel/raised with 1px hairlines | A card must be distinguishable from the page, and hairline structure survives a wall of panels |
| Google Fonts `@import` (Fira Code/Fira Sans, then Outfit/Work Sans) | System UI + system mono stacks | External font fetch sends the visitor's IP to a third party and contradicts the no-external-transmission constraint |
| Radii 8px buttons, 12px cards, 16px modals | 2 / 3 / 4 / 6px | Soft frames weaken the instrument reading |
| `box-shadow` md/lg/xl on cards, `transform: translateY(-2px)` hover, `backdrop-filter: blur(4px)` modal | Hairline separation, one overlay shadow, no layout-shifting hover, opaque dialogs | Shadows and blur on a monitoring surface reduce legibility and read as decoration |
| `transition: all 200ms ease` | `transition: background-color, border-color, box-shadow` at named durations | `all` animates layout properties and is the cause of jank in dense tables |
| Its generic pre-delivery checklist | The §9 measurement gate | A checklist asserts; the token check measures |

The generator's own classification is heuristic and mislabelled a dashboard query twice
(`Analytics Dashboard` with a landing pattern, then `General` with the right pattern). Treat its
**pattern and posture** as vetted, its **palette, fonts and components** as replaced by this
document, and its **category** as meaningless.

### 15.2 Invariants a frontend engineer must not deviate from

1. **Three registers, never merged.** Transport chip (neutral) → arrival pulse strip (ink) →
   workload verdict badge (achromatic) in that order. No composite health score, no
   transport-derived colour on the verdict.
2. **Confidence is `score 0.NN · uncalibrated`, never a percentage, probability, gauge or the
   word "likely".** UNKNOWN shows `score n/a`.
3. **Colour is semantic.** No chromatic button, link, border or background for decoration.
   Interaction is achromatic, including focus.
4. **Every number is mono with tabular figures; every word is sans.**
5. **Every state is a word + a glyph shape + a colour.** Removing colour must not remove meaning.
6. **1px hairlines, not shadows.** Radii ≤6px. No glass, no gradients, no blur, no emoji.
7. **Charts: horizontal gridlines only, threshold lines labelled, no pie/donut/gauge, four
   non-data states implemented (loading, empty, stale, error), text alternative plus data table
   for every chart.**
8. **Tokens come from `design-system/tokens.css`.** No raw hex, no magic spacing, no local
   font-size override. If a value is missing, add it to `tokens.json`, rebuild, and record it.
9. **`python3 scripts/design_check.py` must pass**, and `python3 scripts/build_tokens.py --check`
   must report no drift, before any UI change is committed.
10. **Replay is always visible.** A `REPLAYING` chip plus a persistent banner;
    freshness computed against the recording's clock, never the viewer's.
11. **Every panel answers a question in its title and renders data or an explicit state.**
    No decorative cards, no empty KPI tiles.
12. **No marketing copy, no emoji, no invented vocabulary** (§14).

### 15.3 Open items this document deliberately leaves to Phase D

- Component library choice (React or otherwise) and the chart rendering technology: V1 requires
  aggregates rendered at ≤10 Hz, so a plain SVG/canvas line chart suffices; do not add a charting
  framework without an ADR naming the requirement.
- The exact pulse-strip bucket sizes for live versus replay windows are set in §7.2; the API must
  expose pre-aggregated buckets so the frontend never receives raw events
  (`docs/MASTER_SPEC.md` §10, benchmark 4).
- The verdict history band's retention (60 minutes in V1) is an API concern, not a visual one.

---

*Generated once, at Phase D's start, and changed only by a re-vet. Context for the next owner:
the vendor skill's raw output, the token report and the render are all in `evidence/`.*

---

## 16. Shipped primitives and tokens (GNAR-59)

This section describes what is implemented, not what is aspirational. The React primitives live in
`frontend/src/ui.tsx` (PageHeading, SectionHeading, Button) and `frontend/src/components.tsx`/`ThemeToggle.tsx`
(Panel, StatusTag, Kv, State, Brand, ThemeToggle). The token source is `design-system/tokens.json`;
`python3 scripts/build_tokens.py` projects it to `tokens.css`. Add a token there, never a hardcoded value.

### 16.1 Tokens that carry the shared metrics
- `size.header-bar` (64px) — height of both the public header (`.public-bar`) and the workspace header
  (`.topbar`). They are the same height so the product does not jump between routes.
- `size.logo` (28px) — the brand mark box in every header; identical size and vertical centring.
- `size.content-gutter` (32px) — the horizontal content gutter for every route's main column.
- `size.control` / `size.control-sm` (36px / 30px) — button, input, select and icon-button heights.
- `size.panel-pad` (24px) — the one inner padding for every panel-like surface.
- Typography: `font.size.title-lg` (24px) is the page-title step on every app route (playground, checker,
  replay, workspace) via the shared `.page-title` / PageHeading; the landing hero is the one Persuade-mode
  exception with a larger clamp. `font.size.title-sm` is the section-heading step.
- Motion: `duration.micro` (120ms) press, `duration.standard` (180ms) selection, `duration.emphasis`
  (240ms) movement/highlight; easings `easing.standard` / `easing.enter`. All collapse to instant under
  `prefers-reduced-motion`.

### 16.2 Structural rules the primitives pin
- **Header identity is persistent.** Both shells render the same `Brand` and `ThemeToggle`; only the
  surrounding nav differs. The header never changes height between routes.
- **Badges never collide.** In `PipelineStages` the event and degraded badges live in one flex slot
  (`.stage-badge-slot`) with a real gap; the degraded flag is in normal flow, not absolutely positioned, so
  the two can never overlap at any width or stage state.
- **Tooltips and sticky banners.** The recorded-run banner (`.replaybar`) sticks below the header
  (`top: size.header-bar`) with a z-index below the header, so the header and its mode-chip tooltip are
  never covered.
- **Sidebar coverage.** The workspace grid (`.layout`) paints the full-height rail column with a background
  gradient plus a 1px rule at `size.nav`, so the sidebar column is filled at every content height even when
  the sticky rail box is shorter than the main column.
- **One primary action colour.** Primary actions are LiveLens blue everywhere; there is no black/blue mix.

### 16.3 Usage rules
- Build screens from `PageHeading` (eyebrow → title → lead), `Panel`, `SectionHeading` and the button/field
  classes; do not re-declare header height, gutters, panel padding or title sizes per route.
- One simulation/recorded disclosure per screen, with engineering evidence behind `<details>` progressive
  disclosure; never repeat the same warning in several places.
- When a route disagrees with another, fix the shared primitive or token, not the page.

---

## 17. V2 "Optical Bench" contract (2026-12-28, Phase 1)

V1 sections 1–16 remain the contract for the shipped V1 frontend. V2 adds a namespace (`v2.*` in
`design-system/tokens.json`, emitted as `--v2-*` in `tokens.css`) so each route can migrate without restyling
V1 in one step. The creative direction is `docs/V2_CREATIVE_DIRECTION.md`; the assistant contract is
`docs/V2_ASSISTANT.md`; file ownership is `docs/V2_PLAN.md` §2.

### 17.1 V2 tokens (light and dark designed independently)

| Group | Tokens | Notes |
|---|---|---|
| Surfaces | `v2.color.canvas`, `v2.color.panel`, `v2.color.raised`, `v2.color.sunken`, `v2.color.overlay`, `v2.color.scrim` | Two separately designed appearances; never inverted. |
| Ink | `v2.color.ink.primary`, `v2.color.ink.secondary`, `v2.color.ink.tertiary`, `v2.color.ink.disabled`, `v2.color.ink.inverse` | Text pairs measured in both appearances. |
| Rules / focus | `v2.color.rule.hairline`, `v2.color.rule.strong`, `v2.color.rule.control`, `v2.color.focus.ring`, `v2.color.focus.offset` | 1px structure; 2px focus. |
| Accents | `v2.color.accent.signal`, `v2.color.accent.lens`, `v2.color.accent.selection.bg` | `lens` is reserved for the Lens assistant and reticle. |
| States | `v2.color.state.<state>.fg`, `v2.color.state.<state>.bg`, `v2.color.state.<state>.border` | Six states, word + glyph + colour. |
| Charts | `v2.color.chart.grid`, `v2.color.chart.axis`, `v2.color.chart.series.1`…`v2.color.chart.series.6` | Validated CVD ramp reused. |
| Type | `v2.font.family.display`, `v2.font.family.data`, `v2.font.size.display`, `v2.font.size.display-sm`, `v2.font.size.title`, `v2.font.size.title-sm`, `v2.font.size.heading`, `v2.font.size.body`, `v2.font.size.ui`, `v2.font.size.caption`, `v2.font.size.micro`, `v2.font.size.metric`, `v2.font.tracking.display`, `v2.font.tracking.heading`, `v2.font.tracking.data` | Space Grotesk + JetBrains Mono, self-hosted (OFL). |
| Space | `v2.space.1` … `v2.space.9` (4 → 96 px in a 4px base rhythm) | See token file for exact steps. |
| Radii | `v2.radius.chip`, `v2.radius.control`, `v2.radius.panel`, `v2.radius.surface`, `v2.radius.lens` | 4 / 8 / 16 / 22 / full. |
| Sizes | `v2.size.button`, `v2.size.button-sm`, `v2.size.input`, `v2.size.icon-sm`, `v2.size.icon-md`, `v2.size.icon-lg`, `v2.size.icon-xl`, `v2.size.lens`, `v2.size.header`, `v2.size.rail`, `v2.size.gutter`, `v2.size.panel-pad`, `v2.size.node`, `v2.size.hit-touch` | Button heights 40 / 32 (44 on touch); icons 16 / 20 / 24 / 32. |
| Motion | `v2.duration.press`, `v2.duration.enter`, `v2.duration.emphasis`, `v2.duration.scene`, `v2.duration.lens`, `v2.easing.crisp`, `v2.easing.arrive` | Press 120 ms, enter 180 ms, movement 240 ms, scene 360 ms; reduced-motion collapses all. |
| Elevation | `v2.elevation.none`, `v2.elevation.raised`, `v2.elevation.overlay`, `v2.elevation.lens` | Raised is 1px; only overlays/Lens carry larger shadows. |

### 17.2 Component contract

Each phase renders from these primitives; new props are additive and need a test.

| Component | Props | States | Lives in |
|---|---|---|---|
| `Beam` (pipeline visual) | `stages: {id,name,tech,state}[]`, `activeId`, `degradedId?`, `onSelect(id)`, `mode: '2.5d' \| 'rail'` | idle, active, degraded, failed, unknown, inactive | phase-owned, first built in `frontend/src/routes/Landing.tsx` / shared `frontend/src/lens/Beam.tsx` |
| `StageStation` | `stage`, `index`, `state`, `onSelect`, `selected`, `showEvent` | the six states + selected | same as `Beam` |
| `LensDock` | `state: LensState`, `title`, `body`, `action?: {label,onClick}`, `expanded`, `onCollapse`, `onDismiss` | idle, explaining, validating, processing, waiting, warning, failure, recovery | `frontend/src/lens/LensDock.tsx` (Phase 2) |
| `LensAperture` | `state`, `size` | same eight states | `frontend/src/lens/LensAperture.tsx` (Phase 2) |
| `Panel` (existing) | unchanged plus optional `variant?: 'bench' \| 'instrument'` | loading, empty, error, data | `frontend/src/components.tsx` (Phase 6 may add) |
| `Button` (existing) | `variant: primary \| secondary \| ghost`, `size: default \| small` | rest, hover, focus, disabled, pending | `frontend/src/ui.tsx` (Phase 6 may add) |
| `StateChip` | `state`, `label`, `large?` | six states | `frontend/src/components.tsx` (or lens-owned, Phase 6) |
| `Metric` | `label`, `value`, `unit?`, `delta?`, `target?`, `stale?` | value, stale, missing (`—`) | phase-owned |
| `Chart` (existing `ColumnChart`, `AnomalyChart`, `ChartTable`) | unchanged | loading, empty, stale, error, data | `frontend/src/components.tsx` |
| `RuleFinding` | `hit: RuleHit`, `version`, `onOpen(id)` | passed, warning, error, recommendation, info, insufficient_information, not_applicable | `frontend/src/routes/ArchitectureChecker.tsx` (Phase 4) |
| `DesignNode` | `id`, `label`, `state`, `fields: DesignField[]`, `onSelect` | ok, warning, error, unknown, selected | `frontend/src/routes/ArchitectureChecker.tsx` (Phase 4) |
| `SourceForm` | `kind: 'wikimedia.recentchange' \| 'usgs.earthquakes' \| 'csv.batch'`, `value`, `onValidate`, `onPreview`, `onStart...` | idle, validating, error, preview, running, paused, failed | `frontend/src/routes/Sources.tsx` (Phase 5) |
| `ReplayFrame` | `run: ReplayRun`, `failure: ReplayFailure \| null` | loading, data, unavailable, unpublished, integrity, timeout | `frontend/src/routes/Pipeline.tsx` (Phase 5) |

### 17.3 Usage rules for V2

- Only `v2.*` tokens in new pages; no raw hex, no magic spacing, no local font-size.
- No tracked uppercase eyebrows; sentence-case headings. State labels are the only uppercase words.
- The beam is the only glow; the Lens is the only user of `v2.color.accent.lens`.
- Every component ships its loading, empty, error and reduced-motion states.
