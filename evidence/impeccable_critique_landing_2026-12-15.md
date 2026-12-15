# Impeccable critique — landing recomposed around the pipeline (2026-12-15)

One critique for the material landing change in GNAR-42. Rendered proof is the capture set in
`evidence/landing_p1_2026-12-15/` (landing + playground, light/dark, 1440x900 and 390x844) plus
the degraded-state captures `landing-degraded-{light,dark}-1440.png`. The skill's own engine is
not installed here (see `.agents/skills/impeccable/INSTALL-NOTE.md`); this is a rubric review of
the real captures, not a `impeccable shot` run.

## Mode

Persuade. Success is a visitor understanding, in the first viewport, that LiveLens moves an event
through five stages and shows a failure propagating — then acting on a CTA.

## Scores (heuristic, 0–4)

- Visual hierarchy — 4. The pipeline is the centrepiece: 701px wide, full-height in the hero,
  with the headline and both CTAs sharing one calm left column.
- Product truth — 4. Real DOM, real reducer state; the one degrade control flips exactly the Clean
  stage and the note says what actually happens (quarantine, not drop). Nothing numeric is invented;
  every figure is labelled example.
- Restraint — 4. No gradients, shadows, glass, or invented statistics. State colour is the only
  colour, matching the Instrument Slate rule that a hue is a claim.
- Typography — 4. Native UI face, tight headline tracking, tabular figures on the step counter.
- Accessibility — 4. Axe 0 and painted contrast 0 in both themes; the degrade/step/play controls are
  native buttons; `aria-current="step"` marks the moving event; the pulse respects reduced motion.
- Responsiveness — 4. At 390 the stages stack to one column with no horizontal overflow; headline
  and CTAs stay above the fold.

## Finding and the single fix applied

- Low — the first draft's headline ran to three lines with "data." orphaned on the third line, and
  the demo column was narrower than it needed to be. **Applied once:** rebalanced the hero grid to
  `0.82fr / 1.3fr`, capped the h1 at 2.95rem, and tightened the copy measure to 42ch. The headline
  now reads as a deliberate three-line block and the pipeline gained ~40px of width. Re-captured and
  re-measured; the composition assertion and axe/contrast checks stay green.

## Not changed (deliberate)

- The three-line headline is kept rather than forced to two lines: at 1440 it reads as an editorial
  stack, and shrinking further would weaken the type against the large demo.
- No `impeccable` detector hook, `live`, `generate` or other engine-backed command was run; the
  project's INSTALL-NOTE forbids them.
