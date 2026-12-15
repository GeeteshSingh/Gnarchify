# Development-environment leakage audit (GNAR-59)

Command run in the worktree after the fix, on the built bundle and the rendered DOM:

```
for pat in '~/.capy' '/home/' 'Gnarch' 'Dot' 'GNAR-' 'venvs' 'localhost' 'Docker running' 'TODO' 'FIXME'; do
  echo "$pat => $(grep -rIo -- "$pat" frontend/dist | wc -l)"
done
```

Built bundle result (all zero):

| Pattern | `frontend/dist` matches |
|---|---|
| `~/.capy` | 0 |
| `/home/` | 0 |
| `Gnarch` | 0 |
| `Dot` | 0 |
| `GNAR-` | 0 |
| `venvs` | 0 |
| `localhost` | 0 |
| `Docker running` | 0 |
| `TODO` | 0 |
| `FIXME` | 0 |

Rendered-DOM scan across landing, playground, architecture checker, replay and the workspace
`#home` local-setup screen (`document.documentElement.outerHTML` plus every `aria-label`/`title`/`alt`):
none of the patterns above appear. (`livelens-b` was a false positive from the substring inside the
word "LiveLens-blue" in the audit itself, not in the DOM; it was removed from the pattern list.)

## What was found and changed

| Surface | Before | After |
|---|---|---|
| Workspace local-setup screen (`frontend/src/runtime.ts` → `RuntimeRequired`) | `python3 -m venv ~/.capy/work/venvs/livelens` · `~/.capy/work/venvs/livelens/bin/pip install -r requirements.txt` · `LIVELENS_PROJECT=preview ~/.capy/work/venvs/livelens/bin/python scripts/local_up.py` | `python3 -m venv .venv` · `.venv/bin/pip install -r requirements.txt` · `LIVELENS_PROJECT=preview .venv/bin/python scripts/local_up.py` |
| `README.md` local-runtime block | `~/.capy/work/venvs/livelens` paths | repository-local `.venv` paths |
| `docs/LOCAL_RUN_CONTRACT.md` example | `~/.capy/work/venvs/livelens-b` paths | repository-local `.venv` paths |
| `frontend/scripts/runtime-required.test.mjs` | asserted the old `~/.capy` paths | asserts the portable commands and that no start command contains `~/.capy` or `/home/` |

No thread codes (GNAR-xx), agent names (Gnarch/Dot), internal task identifiers, dev-machine
assumptions or internal implementation commentary were rendered on any public surface. `<title>` is
`LiveLens`; there is no web manifest or distributed asset carrying a machine path.

Provenance disclosures kept on purpose: the recorded-run date (`2026-12-06T01:59:53.065Z`), the
`SIMULATION` / `RECORDED RUN · NOT LIVE` labels, and the integrity-not-authenticity note.
