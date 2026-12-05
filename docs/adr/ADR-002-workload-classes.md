# ADR-002: Workload classes and detector design

Status: Accepted (implemented and tested on synthetic data; real-feed validation pending V1-09).

## Context
The product must label each source STREAMING, MICRO_BATCH, BATCH or UNKNOWN without relying on source identity or transport, and without destabilising ingestion.

## Decision
- Classify from **arrival timestamps only**, plus an explicit end-of-input flag for bounded sources. Transport is detected separately and never passed in.
- Segment arrivals into bursts using a gap threshold of 20x the median recent gap. Extract: median burst size, burst-start period and its robust CV, separation (between-burst gap over within-burst gap), duty cycle (fraction of observed time inside bursts), mean gap, idle time.
- Rules: bounded and fully read means BATCH; fewer than 40 events means UNKNOWN; idle too long means UNKNOWN; at least 6 bursts with robust CV at most 0.35, median burst size at least 2, separation at least 30 and duty at most 0.25 means MICRO_BATCH (period at most 900 s) or BATCH (longer); the same burst structure without regular period means UNKNOWN (irregular bursts); low duty without confirmed structure means UNKNOWN; otherwise a mean gap of at most 10 s means STREAMING; anything slower means UNKNOWN.
- Hysteresis: a new label must hold for 3 consecutive 5-second ticks; an explicit EOF commits immediately.
- Manual override: requires actor and reason, takes precedence, automatic transitions continue in shadow, everything goes to a hash-chained audit log.
- The detector is a pure in-memory state machine with no I/O.

## Consequences
- Known limits (from `evidence/stress_sweep.md`): batches of 2 events read as UNKNOWN; a poll that spreads events over 25% or more of its period reads as STREAMING; steady rates below about 0.1 events/s are UNKNOWN by definition; period jitter above roughly 0.5 and missed batches above roughly 40% degrade to UNKNOWN; BATCH needs at least 6 periods of observation (hours for hourly jobs) unless EOF is explicit; single-event periodic delivery is indistinguishable from a slow stream by timing alone.
- The 900 s micro/batch cutoff and the 10 s streaming gap are definitions, not discoveries; they are configuration.
- Safety of label changes is a pipeline property (control/data-plane split, task V1-14), not something this module can prove alone.

## Alternatives rejected
Using transport or source name (conflates how bytes arrive with how work is delivered); an ML classifier (no real labelled data yet, harder to audit); a single mean-rate threshold (cannot distinguish rate modulation from scheduled bursts).
