# Frontend foundation

Run `npm ci` and `npm run dev` from this directory. The application uses static,
visibly labelled development fixtures; it makes no API calls.

`src/data.ts` defines a provisional presentation model, not a backend API. Once
the backend contract is settled, implement an adapter that validates its payload,
maps transport and workload independently, preserves UNKNOWN and uncalibrated
scores, and explicitly maps loading, empty, stale and error states. Do not wire
fixture values into live views. Data shown here is illustrative, not measured.

This is a shell, not the completed Phase D dashboard: real data, time-series,
replay, acknowledgement, and browser/accessibility verification remain pending.
