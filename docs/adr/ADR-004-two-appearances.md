# ADR-004: Two appearances from one semantic palette

Status: accepted (founder-approved direction, 2026-12-06). Date: 2026-12-06.

`docs/MASTER_SPEC.md` deferred multiple themes to a later gate. The founder approved a
porcelain/graphite visual direction with light and dark appearances, which is a scope change to
that deferral, so it is recorded here rather than applied silently.

## Decision

- `design-system/tokens.json` stays the single source. Every colour token now carries a
  `{ "light": …, "dark": … }` value; nothing else in the token tree is duplicated.
- `scripts/build_tokens.py` emits the light appearance on `:root`, repeats the dark values in a
  `prefers-color-scheme: dark` block for `:root:not([data-theme="light"])`, and also emits explicit
  `[data-theme="dark"]` and `[data-theme="light"]` blocks. The user control writes `data-theme` and
  remembers the choice; "system" removes the attribute so the OS preference applies.
- `scripts/design_check.py` enforces parity for both appearances and re-measures every contrast pair
  and the categorical ramp for each, so a light value cannot ship unmeasured.
- Non-colour tokens changed once with the new direction: the sans stack is the native system stack,
  radii are 7px (controls) and 14px (panels), and the mono stack is reserved for hashes and offsets.

## Measured outcome

Both appearances pass WCAG 2.2 AA for every asserted text and non-text pair, and the six-hue
categorical ramp keeps a CIEDE2000 floor of 14.2 (light) and 8.9 (dark) across protanopia,
deuteranopia and tritanopia. The numbers are printed by `scripts/design_check.py` and stored in
`evidence/`.

## Consequences

- Two appearances must be re-measured in CI on any token change; the check fails if either drifts.
- Charts and state chips must never rely on hue alone, because the light ramp achieves its
  separation through luminance as well as hue.
- A third appearance (for example a high-contrast theme) is still out of scope and would need its
  own ADR.
