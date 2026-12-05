# Final contract integration notes

Backend: `GNAR-11-phase-b` at `459562719126e6eb7ca3020c0cd2eb7d10dfcaf2`, run via uvicorn against a scratch synthetic SQLite projection and `LIVELENS_DATA_MODE=synthetic`. No upstream source, broker, or source state was started. The synthetic database contains a single manually inserted minute count.

`frontend_final_contract_2026-12-06.log` records actual HTTP responses and the first browser/test/build/audit/design run. After a responsive CSS adjustment, `frontend_final_contract_verified_2026-12-06.log` records the repeat; its enclosing command exited 129 after producing the complete check output. `frontend_final_loading_2026-12-06.log` records an initial CDP harness failure after the loading assertion passed: React's aborted request left an invalid interception ID in the harness. The harness was corrected to disable interception rather than continue stale IDs. `frontend_final_loading_retry_2026-12-06.log` records the successful browser rerun, including loading, stale, error and retry assertions. The two `frontend_final_contract_verified_*.png` screenshots are from the successful rerun.

The temporary API and Chrome processes were stopped after the run. Shared status and evidence indexes remain for the integration owner.
