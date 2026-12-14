# Impeccable critique — landing / playground / workspace shell (2026-12-14)

Method: ⚠️ DEGRADED: single-context (delegated run — the impeccable engine is not installed
in this project; per `.agents/skills/impeccable/INSTALL-NOTE.md` the detector, live-server and
`generate` commands are not used. Assessment A ran as a design review of the 12 captures;
Assessment B (deterministic detector) unavailable for the same reason.)

Targets reviewed: `evidence/landing-{light,dark}-{1440,390}-2026-12-14.png`,
`evidence/playground-*`, `evidence/workspace-*`, plus the source in `frontend/src`.

## Design specificity

Grounded: the five-stage strip names the real architecture (source adapters, Kafka/Bronze,
Silver, Gold, API/dashboard) and the mode chip ties directly to the product's honesty about
live vs recorded vs example data. It could not be lifted unchanged onto an unrelated product.
Restraint suits the Operate/Read register the workspace needs; the landing reads as Persuade.

## Findings (all applied or consciously accepted in one pass)

- **F1 (P2, hierarchy) — hero lacked display presence.** At 36px the headline sat at the same
  scale as the section headings. *Fix applied:* hero h1 uses a display clamp
  (`clamp(2.25rem, 1.4rem + 3.4vw, 3.4rem)`) so it leads at 1440 and stays 36px at 390.
- **F2 (P2, contrast) — mode chip basis text failed contrast.** `opacity: 0.85` on the basis
  span dropped axe `color-contrast` on `.mode-basis`. *Fix applied:* removed the opacity; the
  basis now uses the same passing foreground as the label.
- **F3 (P3, IA) — mode chip hidden on mobile while ingest state is unknown.** The
  `DATA MODE · unavailable` badge is hidden under 768px (existing behaviour). When a real mode
  exists it renders as `.mode` and is shown; the honest unavailable state is still named in the
  footer. Accepted, not changed, to avoid inventing a mode on mobile.
- **F4 (P3, redundancy) — simulation pill + explanatory sentence repeat.** Kept deliberately:
  the brief requires a plain-language explanation and explicit labelling; erring on the side of
  honesty is worth the small repetition.
- **F5 (P3, decoration) — stage connector arrows are low-contrast.** They are structural, not
  decorative, and the order is also carried by the numeric index and list semantics, so a
  screen reader or a low-vision user never depends on the glyph. Accepted.

## Strengths

1. The five-stage visual is a real reusable component (`PipelineStages`), not a decorative
   chart, and is identical on landing and playground.
2. The mode indicator is prop-driven with a keyboard-reachable explanation — no guess anywhere;
   verified axe/contrast-clean in both themes.
3. The workspace IA keeps every historical deep link and its honest error/absence states.

No new dependencies, no fabricated numbers, no decorative charts. Findings F1 and F2 were the
only changes applied, in one batch, before the final capture set.
