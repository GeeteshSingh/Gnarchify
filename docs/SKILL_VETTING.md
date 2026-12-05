# Skill vetting — third-party skills for LiveLens

Rules that govern this document: `CREW.md` §Skills and `docs/MASTER_SPEC.md` §1.5, §9.
Pinning and execution evidence: `evidence/skill_pin_2026-12-06.md` and
`evidence/skill_pin_2026-12-06.json` (sha256 of every installed file). Baseline measurements:
`docs/SKILL_EFFECTIVENESS.md`.

Three skills are allowed. Everything else is off by default and needs the person's explicit
approval. Installed skills are never edited; a change means re-vet and re-pin.

| Skill | Official source | Pinned commit | Licence | SPDX | Decision |
|---|---|---|---|---|---|
| ponytail | github.com/DietrichGebert/ponytail | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` | MIT | `MIT` | installed as instructions (`AGENTS.md`) |
| ui-ux-pro-max | github.com/nextlevelbuilder/ui-ux-pro-max-skill | `d13dcbe5d2ebc8c31b9bc140614fe3ca55e2634f` | MIT | `MIT` | installed, deferred to Phase D |
| impeccable | github.com/pbakaus/impeccable | `fd00b34ef636a3b69b82e500b18370664dc9274e` | Apache-2.0 | `Apache-2.0` | installed, scripts excluded, not invoked until the frontend runs |

---

## 1. ponytail — engineering-efficiency principles

**Source.** `https://github.com/DietrichGebert/ponytail`, default branch `main`, pinned
`ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` (2026-11-22), package version 5.3.3.
**Licence.** `LICENSE` read in full: MIT, "Copyright (c) 2026 DietrichGebert". SPDX `MIT`.
**Inventory.** 219 files at the pinned commit: `AGENTS.md`, `skills/ponytail*/SKILL.md` (6),
`hooks/` (18 JS/TS/PS1/sh), `scripts/` (6 JS), `.opencode/plugins/` (3), `pi-extension/` (2 JS),
`__init__.py` (Hermes plugin), `benchmarks/` (JS + Python harness), `tests/` (24 JS), 12 host
plugin manifests (`.claude-plugin`, `.codex-plugin`, `.qoder-plugin`, `.devin-plugin`, …),
examples, i18n READMEs, assets.

Executable files, read and recorded one line each:

| File | What it does |
|---|---|
| `hooks/ponytail-activate.js` | SessionStart hook: writes a per-project mode flag, prints the ruleset (the `AGENTS.md` text) into the session, spawns `ponytail-map.js` with a 3 s timeout, nudges statusline setup. |
| `hooks/ponytail-mode-tracker.js` | UserPromptSubmit hook: parses `/ponytail lite|full|ultra|off|default`, writes the mode flag, may write `~/.config/ponytail/config.json`. |
| `hooks/ponytail-config.js` | Config helpers: paths under `$CLAUDE_CONFIG_DIR`/`~/.config/ponytail`, env overrides `PONYTAIL_DEFAULT_MODE`, `PONYTAIL_HIDE_STATUS`, `PONYTAIL_QUIET_STARTUP`. |
| `hooks/ponytail-runtime.js` | Host detection (Copilot/Codex/Qoder/Cursor/CodeBuddy), mode-flag read/write, hook JSON output. |
| `hooks/ponytail-instructions.js` | Returns the ruleset text, filtered by level; reads `skills/ponytail/SKILL.md`. |
| `hooks/ponytail-map.js` | Codebase map: `git ls-files` + regex per language, prints top-level symbols inside a 2 000-char budget. Read-only. |
| `hooks/ponytail-subagent.js` | SubagentStart hook: injects a one-line reminder to reuse existing code. |
| `hooks/ponytail-band-import.js` | Imports past Claude Code session JSONL into a local CSV ledger; hardcoded USD price table; no network. |
| `hooks/ponytail-statusline.{sh,ps1}` | Statusline scripts: print the active mode from the flag file. |
| `hooks/band/{register.tsx,board.ts,metrics.ts,logo.ts,types.d.ts}` | Local task-board UI: writes `board.html` and CSV ledgers; the only `fetch` in the repo is an optional user-configured webhook (`options.webhookUrl`), off by default. |
| `.opencode/plugins/{index.js,ponytail.mjs,ponytail-frontmatter.cjs}` | OpenCode plugin wrapper: same ruleset injection for that host. |
| `pi-extension/index.js` | pi-host extension: command handling for the same modes. |
| `__init__.py` | Hermes host plugin: exposes the mode commands and reads `skills/ponytail/SKILL.md`. |
| `scripts/uninstall.js` | Removes ponytail state from `~/.claude`, `~/.cursor`, `~/.config/ponytail`, and its `statusLine` entry from `settings.json`; leaves other tools' entries intact. |
| `scripts/cursor-hooks.js` | Merges/removes ponytail entries in `~/.cursor/hooks.json`. |
| `scripts/build-openclaw-skills.js`, `publish-openclaw-skills.js`, `check-rule-copies.js`, `check-versions.js` | Maintainer tooling: generate skill copies, publish to a git subtree, verify rule copies are identical, check version strings. |
| `benchmarks/**/*.js|*.py` | Benchmark harness for the author's own claims: `promptfoo` configs, LOC/correctness graders, and an agentic harness that calls the Anthropic API with `ANTHROPIC_API_KEY` (`benchmarks/.env.example`). Not part of the skill payload. |
| `tests/*.js` | Node `--test` suite covering the hooks and manifests. |

**Egress and secrets.** No network client in any runtime path: grep for `fetch(`, `XMLHttpRequest`,
`socket`, `http.request`, `urllib.request`, `requests.` finds only (a) `hooks/band/register.tsx`'s
opt-in webhook, (b) the benchmark harness (Anthropic API, requires `ANTHROPIC_API_KEY`, not
installed and not run), (c) `benchmarks/agentic/tasks.py` talking to `127.0.0.1` for its own
fixture server. No telemetry, no analytics, no postinstall/preinstall hook in any `package.json`
(`scripts` are `test` only). No API key is required for the skill itself.
**Dependencies.** None at runtime. The hooks are Node builtins only; the Hermes plugin is Python
stdlib; the benchmarks need `promptfoo` and network, and are not used.
**Prompt hygiene.** The rule text is the one read below. It contains no instruction to exfiltrate,
install tooling, or override a project rule; its own "Never cut" line already ranks security and
accessibility above brevity, which matches `CREW.md` §Instruction priority.
**Conflict found.** None on the rules themselves. The *delivery form* conflicts: every host hook
writes user-global state (`~/.claude`, `~/.cursor`, `~/.config/ponytail`) and the plugin manifests
would install hooks — both forbidden by the brief ("never install plugins, hooks, MCP servers, or
anything user-global").
**Decision: installed as instructions, no runtime, no `.agents/skills/` copy.**
`AGENTS.md` at the repository root carries the distilled rule set (3 085 bytes / 745 tokens,
`o200k_base`) with the instruction priority stated and no duplication of `CREW.md`. The tree
ships `AGENTS.md` and `.agents/rules/ponytail.md` as the primary payload; `skills/ponytail/SKILL.md`
adds only a level table (lite/full/ultra) and a session-persistence line, and the
`ponytail-audit|debt|gain|review|help` sub-skills are host-command wrappers. The instruction form
is therefore sufficient: installing a skill folder would duplicate ~3.5 KB of text that the
project already carries, and the runtime is exactly the part we refuse.

---

## 2. ui-ux-pro-max — design foundation

**Source verification.** The spec names the skill, not the owner. Verified official source:
`https://github.com/nextlevelbuilder/ui-ux-pro-max-skill` — the repository named by the project's
own site `uupm.cc` ("Official GitHub repo"), by the npm package `ui-ux-pro-max-cli`, and by the
skill's own `CLAUDE.md`. Third-party mirrors exist (`davila7/claude-code-templates`,
`valeriibeck-star/claude-skills`, `inneruser` on skills directories); none was used.
Default branch `main`, pinned `d13dcbe5d2ebc8c31b9bc140614fe3ca55e2634f` (2026-12-05,
`v2.15.0-134-gd13dcbe`, release v2.15.0). Remote `HEAD` at vetting time equals the pin.
**Licence.** `LICENSE` read in full: MIT, "Copyright (c) 2024 Next Level Builder". SPDX `MIT`.
**Inventory.** Installed tree is 89 files (3.9 MB): `SKILL.md` (18 121 B), `references/quick-reference.md`,
`references/pro-rules.md`, `data/` (30 CSV/JSON: 80 styles, 194 palettes, typography, charts, UX
guidelines, icons, motion, per-stack CSVs for 23 stacks, `data-provenance.json`,
`google-font-licenses.json`), `scripts/` (6 Python + pytest suite with 24 test modules and fixtures).

Executable files, read and recorded:

| File | What it does |
|---|---|
| `scripts/search.py` | CLI entry: BM25+regex search over the CSVs, `--domain`, `--stack`, `--design-system`, `--json`, `--tokens dtcg|css`, `-f ascii|markdown`; prints and optionally persists. |
| `scripts/core.py` | Search engine: loads the CSV catalogs into memory, scores with BM25 plus regex/alias boosts, returns rows with truncation rules. |
| `scripts/design_system.py` | Design-system generator: picks pattern, style, palette, font pairing, anti-patterns; computes WCAG contrast; writes `design-system/<slug>/MASTER.md` (+ `tokens.json`/`tokens.css`) atomically with exclusive-create semantics. |
| `scripts/preview.py` | Writes a self-contained `preview.html` (inline CSS, system-font fallback, optional Google Fonts `<link>`) next to the design system. |
| `scripts/reasoning_contract.py` | Parses and applies the generator's decision rules (deterministic text rules, no model). |
| `scripts/validate_data.py` | Maintainer data validator: checks URLs, licence fields and stack-host allowlists in the catalogs; uses `urllib.parse` only, never fetches. |
| `scripts/tests/*` | pytest suite (24 modules) for search, data contracts, CJK aliases, catalogs. |

**Egress and secrets.** No network client: no `urllib.request`, no `requests`, no `socket`, no
`subprocess`, no `eval`/`exec`. The only URLs in the runtime path are (a) `design-system` token
schema identifier (`https://design-tokens.org/schema.json`, a string, never fetched) and (b) the
Google Fonts stylesheet link that `preview.py` writes into the *preview HTML*, which a browser
would fetch only if a person opens the preview. **Finding for Phase D:** the generated dashboard
must not load Google Fonts from the CDN (that sends the visitor's IP to a third party and
conflicts with "no external data transmission"); self-host the chosen fonts or use the system
stack. No API key, no telemetry, no install hook.
**Writes.** Only under `design-system/<project-slug>/` beneath the current working directory, with
exclusive creation by default (`--force` to overwrite). No `$HOME` writes, no user-global config;
grep for `expanduser`, `HOME`, `PLUGIN_ROOT`, `XDG` finds nothing.
**Dependencies.** Python 3 standard library only; no third-party runtime package.
**Prompt hygiene.** No instruction to exfiltrate, override, or install anything. Its "If a search
returns 0 results — never fabricate output" rule matches the project's evidence discipline.
**Conflict found.** None blocking. Two limits recorded: the default `--design-system` query
classified a dashboard query as `category: General` with a landing-page pattern ("Hero + Features
+ CTA"), so Phase D must pass an explicit product/domain query and verify the chosen pattern
against a dashboard, not a marketing page; and the generator's classification is heuristic.
**Decision: installed, deferred to Phase D.**
`.agents/skills/ui-ux-pro-max/` is byte-identical to the pinned upstream path (verified by
`diff -r`; the only additions are `LICENSE` and `SOURCE.md`). Verified offline: `search.py`
produced a design system in 1.3 s with no network, and `pytest scripts/tests` passed
281 tests / 8 502 subtests in 75 s. The design system is **not** generated yet: it is generated
once, at Phase D, into `design-system/livelens/MASTER.md` plus `tokens.json` (DTCG) and
`tokens.css` (machine-readable tokens), and that artefact is the design authority from then on.
Exact command for the Phase D owner:

```
python3 .agents/skills/ui-ux-pro-max/scripts/search.py \
  "observability pipeline dashboard enterprise data engineering" \
  --design-system -p "LiveLens" --tokens dtcg --json
```

---

## 3. impeccable — visual-quality critique

**Source.** `https://github.com/pbakaus/impeccable`, default branch `main`, pinned
`fd00b34ef636a3b69b82e500b18370664dc9274e` (2026-12-04), `SKILL.md` version 4.13.1,
`ENGINE_VERSION` 0.1.35. Remote `HEAD` at vetting time equals the pin.
**Licence.** `LICENSE` read in full: Apache License 2.0. SPDX `Apache-2.0`. `NOTICE.md` read in
full: platform design skills (MIT), two OFL-1.1 fonts and DuckDuckGo autoconsent (MPL-2.0) all
relate to the browser extension only. `LICENSE` and `NOTICE.md` are retained in the install.
**Inventory.** Upstream skill path: 51 files — `SKILL.md` (12 679 B), `reference/` (50 markdown
playbooks: critique, critique-rubric, audit, craft, polish, harden, adapt, animate, layout,
typeset, document, live, hooks, doctor, foundations, native iOS/Android variants, degraded
fallbacks), and `scripts/` (13 files: `impeccable` launcher, `impeccable.cmd`,
`engine-checksums.txt`, `live-browser*.js`, `modern-screenshot.umd.js`, `command-metadata.json`,
font index data).

Executable files, read and recorded:

| File | What it does |
|---|---|
| `scripts/impeccable` | POSIX-sh launcher for a compiled Rust engine: probes candidates, verifies sha256 against `engine-checksums.txt`, and as a last resort **downloads** `impeccable-linux-x64` from `https://github.com/pbakaus/impeccable/releases/download` into `~/.impeccable/bin/<version>/`. |
| `scripts/impeccable.cmd` | Windows equivalent of the same launcher. |
| `scripts/live-browser.js` (567 KB) | Script injected into the running page in `live` mode; talks to a `localhost:8400` server via `fetch`, offers element picking and manual-edit stash/discard. |
| `scripts/live-browser-dom.js`, `live-browser-session.js`, `live-browser-ignores.js` | DOM helpers, session state and ignore rules for the live picker. |
| `scripts/modern-screenshot.umd.js` | Bundled `modern-screenshot` UMD build used by the engine for captures. |
| `scripts/engine-checksums.txt` | sha256 for the five platform binaries of engine 0.1.35. |
| `scripts/data/font-index*.json` | Offline font index for typography suggestions. |

**Egress and secrets.** The `scripts/` runtime downloads and executes a **compiled binary that is
not in the repository and cannot be read** (`bin/` is gitignored; the checksum pins integrity, not
behaviour), writes user-global state under `~/.impeccable`, and `live` mode injects a script into
the app under test and asks the user to patch the app's CSP to allow `http://localhost:8400`.
No API key, no telemetry, no analytics. The instruction payload (`SKILL.md`, `reference/`) itself
makes no network calls; its `npx impeccable install` mentions live in `reference/hooks.md`, which
installs a host hook — both forbidden here.
**Dependencies.** The instruction payload has none (Markdown only). Every command that shells out
to the engine needs the downloaded binary, and screenshot capture normally needs a browser
automation stack.
**Prompt hygiene.** No instruction to exfiltrate, override the spec, or install tooling in the
installed payload. `reference/critique.md` writes its report into `.impeccable/critique/` in the
project, which the install note redirects to `evidence/`.
**Conflict found.** The unauditable auto-downloaded engine plus CSP patching conflicts with
`CREW.md` §Security (pinned, inspected, no external transmission beyond the person's click) and
with the brief's "never install plugins, hooks, MCP servers". The conflict is with the runtime,
not the critique method.
**Decision: installed, scripts excluded, deferred until the frontend runs.**
`.agents/skills/impeccable/` holds `SKILL.md` + `reference/` byte-identical to the pin, plus
`LICENSE`, `NOTICE.md`, `SOURCE.md` and a project-owned `INSTALL-NOTE.md` that records the
exclusions and the rules: screenshots come from Capy's own browser tooling, the critique report
goes to `evidence/impeccable_critique_<date>.md`, and **one critique per material screen change —
never twice on unchanged screens**. It must not be invoked before Phase D has a running
frontend.

---

## 4. Not installed — awaiting explicit approval

Graphify, Unslop, Codegraph, Caldoai, Gravitas: not installed, awaiting explicit approval. No
clone, no inspection beyond the name, no files in `.agents/skills/`. `CREW.md` §Skills keeps them
off by default; the person must approve one by name before any work starts.

## 5. What was deliberately not installed

- ponytail hooks, host plugins (`.claude-plugin`, `.codex-plugin`, `.qoder-plugin`,
  `.devin-plugin`, `.kimi-plugin`, `.grok-plugin`), the OpenCode plugin, the pi extension, the
  Hermes `__init__.py`, the statusline scripts and the benchmark harness.
- impeccable `scripts/` (engine launcher, live-browser injection, screenshot bundle) and the
  `live`, `generate`, `hooks`, `doctor`, `foundations`, `pin` commands that depend on it.
- Nothing user-global: no `~/.claude`, `~/.cursor`, `~/.impeccable`, `~/.config/ponytail` writes;
  no settings files edited.
