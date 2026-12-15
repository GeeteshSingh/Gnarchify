# Theme reality and Lighthouse (GNAR-59)

All artefacts below were captured from a `vite preview` of branch head **`6de9e01`** (PR #54). The
workspace local-setup panel was confirmed by DOM read on that build before capture:

```
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
LIVELENS_PROJECT=preview .venv/bin/python scripts/local_up.py
```

`design-contact-sheet.mjs` now asserts this text and fails if it contains `capy/work` or `/home/`.

## Contact-sheet theme check

`scripts/design-sheet-verify.mjs` (light vs dark, 1440×900):

| Sheet | mean luminance |
|---|---|
| `contact-light-1440.png` | 172.4 |
| `contact-dark-1440.png` | 31.3 |
| differing pixels (>8) | 68.4% |
| luminance delta | 81.8% → **PASS** (bar: >15% luminance or >25% pixels) |

## Recording theme check

`session-light.webm` starts light and ends on the dark theme (the final step clicks the theme
toggle). First frame vs last frame:

| Frame | mean luminance |
|---|---|
| t=1s | light |
| t≈end | dark |
| differing pixels | 99.8% → theme change is real and in sequence |

The recording walks, in order: landing playback + degrade/restore → open playground → play / pause /
resume / restart / step / scrub → stage selection → source-failure scenario + propagation → open
architecture checker → choose preset → Validate → expand a finding → enter workspace → open recorded
run (hover the mode chip, scroll windows) → return to landing → theme toggle to dark. A visible cursor
is moved and clicked with real CDP mouse events throughout.

## Lighthouse (Chrome headless, built bundle)

| Page | Mobile perf | Mobile a11y | Desktop perf | Desktop a11y |
|---|---|---|---|---|
| Landing | 99 | 100 | 100 | 100 |
| Playground | 99 | 100 | 100 | 100 |

Bar: mobile performance ≥ 90, accessibility ≥ 95. Raw JSON: `lighthouse-*.json`.
