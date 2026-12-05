# Resource usage

Capy thread usage is a point-in-time measurement, not a product telemetry feature. For a
repeatable snapshot, call `tools.thread.get` with `thread_id: "this"` and record the timestamp,
thread code, and returned `cost` object. Preserve the scope: `cost.own` is the thread's own usage;
the top-level object may include other work. Capture a final snapshot after work completes when
available. Do not commit sensitive thread content.

## Observed snapshot

On 2026-12-05, GNAR-10 returned 40,039 tokens (4,197 uncached input, 35,584 cache read,
0 cache write, 258 output, 0 reasoning), an estimated $0.01 and $0.00 charged, across two turns.
Its `own` totals matched the top-level totals at that snapshot. This is a partial run, not the
final task cost.

The response did not provide a credit balance, credits consumed, or a comparable baseline;
those fields and any savings are unavailable, not zero. Dollar estimates are not credit usage.
Report later measurements with their source and scope; do not infer savings from smaller code.
