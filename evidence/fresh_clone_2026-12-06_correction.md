# Correction to `evidence/fresh_clone_2026-12-06.log`

The file `evidence/fresh_clone_2026-12-06.log` is unchanged. Its 6-line header is wrong in one place:
it names the run's ports as `api=8358 kafka=9426 replay=9792 apicurio=9866`, which are the ports of an
**earlier attempt** at the same script (project `fresh-1796530146`, 285 s, the run taken before the
readiness poll was fixed). The transcript below that header is the later, final run: project
`fresh-1796530722`, **api=8189 kafka=9306 replay=9778 apicurio=9878**, which is what its own
`project=...` line and every JSON block in the transcript print, and the 55 s total, the 31 s venv and the
`+50 s` "stack reachable" marker all belong to it.

What is true about that run, from the transcript itself, not the header:

- commit `3142180` cloned into `/tmp/livelens-fresh-*` (`files: 426, tracked size: 12M`);
- `pip install -r requirements.txt` in a fresh venv in 31 s, imports OK;
- isolated broker + consumer + API on api=8189 / kafka=9306 / replay=9778 / apicurio=9878 with
  `LIVELENS_SOURCE=none`, `state: running`, `probes.api_reachable: true`,
  `broker_container_healthy: true`, `kafka_reachable: true` at `+50 s`;
- `/health` 200 with `overall_status: degraded`, `source: unknown`, `consumer: retrying` (correct with
  no source started);
- checkout clean, teardown removed its own container and volume, and every container that was running
  before the run (`livelens-*`, `threadwise*`) was re-inspected as still running;
- `RESULT: PASS`, elapsed 55 s.

How the error happened and what stops it recurring: the header was written by hand from the earlier
attempt's console output instead of from the transcript being pasted under it. `scripts/verify_fresh_clone.sh`
now opens its own transcript with a `command line` step (UTC timestamp, argv, cwd) and its `host and
versions` step prints `project=... api=... kafka=...` and the short sha being cloned, so a header can be
checked against the body it precedes. Any later run's ports appear twice, from the run itself.

Nothing else in the evidence set depends on the wrong numbers: the timings quoted in `STATUS.md`,
`docs/BACKLOG.md` (V1-19), `docs/ACCEPTANCE_CRITERIA.md` (AC-V1-01) and `docs/EVIDENCE.md` are the 55 s /
31 s / +50 s of this transcript, and the ports are not quoted in any of them.
