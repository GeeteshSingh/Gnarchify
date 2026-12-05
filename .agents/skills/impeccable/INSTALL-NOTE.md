# Local install note — impeccable (not part of upstream)

Installed from pbakaus/impeccable at commit `fd00b34ef636a3b69b82e500b18370664dc9274e`
(skill version 4.13.1, engine 0.1.35). Licence Apache-2.0; see `LICENSE` and `NOTICE.md`.

This copy contains `SKILL.md` and `reference/` only. Upstream's `scripts/` directory was
deliberately excluded by the vetting owner (`docs/SKILL_VETTING.md`, section 3):

- `scripts/impeccable` is a launcher that downloads an unauditable compiled engine binary from
  GitHub releases into `~/.impeccable/bin` on first use, and writes user-global state.
- `scripts/live-browser*.js` injects a script into the running page and talks to a
  `localhost:8400` server, which also requires patching the app's CSP.

## Rules for this project

1. Capture screenshots with Capy's own browser tooling, at desktop and narrow viewports.
   Never run `impeccable shot`, `live`, `generate`, `hooks`, `doctor`, `foundations`, `pin`,
   or `context`: the engine they call is not installed here and will not be.
2. Write the critique report to `evidence/impeccable_critique_<date>.md`, not to
   `.impeccable/critique/`. `.impeccable/` is gitignored if a command ever creates it.
3. One critique per material screen change. Never re-run it on unchanged screens; cite the
   earlier report instead, with its evidence filename.
4. A finding never overrides security, data integrity, correctness, delivery guarantees,
   idempotency, testing, accessibility, or the master spec. Fix the UI, not the rule.
