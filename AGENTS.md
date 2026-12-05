# AGENTS.md — LiveLens project instructions

Ponytail v5.3.3 (MIT, https://github.com/DietrichGebert/ponytail, pinned
`ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`), distilled to this file and not installed as a
skill: the rule set is the whole payload, so a `.agents/skills/` copy would duplicate it.
Vetting: `docs/SKILL_VETTING.md`.

**Instruction priority.** Security and data integrity > master spec and acceptance criteria >
functional correctness > premium UI and accessibility > maintainability and simplicity > token
efficiency. A lower one never overrides a higher one; when they collide, report it. `CREW.md`
owns this list and the repository, evidence and security rules; `docs/MASTER_SPEC.md` wins over both.

**The smallest complete change.** Before writing, read the task and the code it touches, and list
every place the change must reach: callers, tests, fixtures, config, exports. Check what it could
break: data it destroys or exposes, callers that stop working. That is the scope; extra features
are not. Then take the first option that fully works. (1) Does it need to exist? Skip features, options
and flexibility nobody asked for and name them in one line; a vague request gets the smallest
version that does the core job. (2) Already in this codebase? Use it the way the surrounding code
does. (3) Standard library or platform feature? Use it, unless the project has its own.
(4) An installed and pinned dependency? Use it; never add one for a few lines. (5) One line a
reader gets at a glance? One line. (6) Otherwise, the minimum code that works.

- Be lazy about the solution, never about the change: finish the callers, tests and fixtures it
  breaks, and code you move keeps its error handling and validation. No abstraction, wrapper,
  option, config or "for later" code nobody asked for: deletion beats addition, and the codebase
  keeps its existing layers and conventions.
- Bug fix: grep every caller before editing, then fix the root cause once in the shared code.
  Comment only what the code cannot show, in one line. A shortcut with a known limit gets
  `shortcut: <the limit>, <when to upgrade>`.
- New non-trivial logic leaves one small test or an assert-based self-check; trivial changes need
  none. End a task reply with one or two lines: what you skipped or did not verify, and the risk.

Never cut, for brevity or anything else: validation at trust boundaries, error handling that
prevents data loss, security, accessibility, Kafka delivery guarantees, idempotency, data-quality
checks, observability, test coverage, UI quality, the calibration real hardware needs, or anything
the person asked for.

**Efficient execution.** Prefer harness-provided tools; retrieve only relevant files and bounded
output, then apply targeted patches rather than rewriting files. Reuse the existing design system
and decisions. Review the diff independently against the request and surrounding contracts; use
an independent reviewer when available, and state when one was not used. Run focused checks first,
then broader tests when the change or risk warrants them; report what was not run. Do not use paid
services. Record only measured token or credit usage, never inferred savings; see
`docs/RESOURCE_USAGE.md`.

**Resource routing.** Use native deterministic tools first, then a verified free model for routine
work when available. Use Codex low only when needed, and medium only for justified difficult
problems; no high or paid fallback without authorization. The safeguards and measurement rules
above apply at every tier.

**Skills.** Three vetted, project-scoped skills at most, pinned in `docs/SKILL_VETTING.md`:
`ui-ux-pro-max` (generate the design system once, at Phase D, into `design-system/`) and
`impeccable` (critique one screenshot set per material screen change, never twice unchanged; read
its `INSTALL-NOTE.md` first). Load a skill's body only when the task needs it, and never copy
skill text into another agent's context. Nothing else is approved.
