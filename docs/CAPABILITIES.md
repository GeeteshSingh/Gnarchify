# Capability audit (actual probes)

Probed in the session that produced this repository. A different agent runtime (for example capy.ai) must re-run this audit and overwrite this file before assigning work.

| Capability | Result | Probe |
|---|---|---|
| OS / CPU / RAM | Ubuntu 24.04.5, 1 vCPU, ~4 GB RAM, 10 GB free disk | `nproc`, `free -m`, `df -h` |
| Python | 3.12.3, stdlib plus numpy 2.5.4, pandas 3.0.6. No pytest, no fastapi, no kafka client, no pyspark, no pyarrow, no duckdb | `pip3 list` |
| Node / npm | v22.23.5 / 10.9.9 | `node --version` |
| Java | JRE 21 present; `javac` absent | `java --version`, `command -v javac` |
| Git | 2.43.0, local repository only | `git --version` |
| Docker | **Not installed** | `command -v docker` |
| Network | **None**: DNS fails, `pip download` fails | `curl https://github.com`, `pip3 download` |
| Subagents / isolated worktrees | **Not available** in this session (single agent) | n/a |
| Browser automation | Not available | n/a |
| GitHub access / CI | Not available | n/a |

Consequences recorded as limitations:
- Everything that needs Docker, a broker, the network, third-party packages or a browser is **not executed** here. Those backlog items are marked BLOCKED, not done.
- Reviews in this session were single-agent. No independent reviewer approved anything.
- Tests use `unittest` because pytest is unavailable.
