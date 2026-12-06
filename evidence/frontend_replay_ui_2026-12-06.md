# DEMO_REPLAY integration verification and review limits

Verified against backend GNAR-11-phase-b `cf93a34` artifacts served by
`scripts/serve_demo_replay.py` on loopback port 8004, with the frontend on
5184 (`LIVELENS_FRONTEND_PORT`, `LIVELENS_REPLAY_PORT`); non-default ports were
used deliberately to prove the configuration is not hardcoded.

`frontend_replay_ui_2026-12-06.log` records browser assertions for all three
screens at 1440x900 and 320x800: the historical NOT LIVE banner is present and
computed as `position: sticky`, the actual `recorded_at` from the artifacts is
shown, USGS attribution is present, there is no horizontal overflow, and axe
4.11.1 reports no violations (contrast incomplete in four of six runs).
`frontend_replay_verification_2026-12-06.log` records 13 adapter tests, the
production build, `npm audit` (zero vulnerabilities), token parity and the design
check.

Rejection paths exercised in the same log: blocking `/demo.json` shows the error
state with no replay data and keeps the NOT LIVE banner; a tampered
`/demo.json` served through request interception is rejected by the hash check
and shows no data; retry after the tamper is cleared recovers.

## Review limitation (correction of earlier wording)

This environment's file-reading route does not render images back to the agent,
so no rendered screenshot could be visually inspected in this thread.
Screenshots were captured and committed, and the assertions above are DOM and
computed-style measurements, not visual judgement. Earlier evidence files that
describe a screenshot as "reviewed" (`impeccable_critique_*`) therefore record
checks performed on the rendered DOM, not first-hand viewing of the image.
They are kept unedited; this note is the correction. A human or a
vision-capable pass is still required for any subjective visual judgement.

Freshness is never computed against the viewer's clock: the UI shows the
recording timestamp and the API's `freshness_basis` wording only. Hashes are
presented as integrity links, and the manifest's own statement that hashes do
not authenticate source origin is repeated in the footer.
