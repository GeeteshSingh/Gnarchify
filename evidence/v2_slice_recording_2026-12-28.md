# V2 vertical slice — recordings (GNAR-82, 2026-12-28, revision 2)

## walkthrough.mp4

Command: `node renders/v2-slice/record.mjs` — headless Chrome + SwiftShader 1440×900, CDP
`Page.startScreencast` (JPEG q85), ffmpeg 7.0.2 static (`libx264`, crf 24, yuv420p, 15 fps).
Tour: landing light → landing Backpressure dark → landing Quarantine light → pipeline lab `?autoplay=1`
(dark: the 30-second failure, propagation and recovery) → Lens state sheet → workspace → onboarding →
landing recovery state (dark).
Output: `renders/v2-slice/walkthrough.mp4` (~67 s, 1440×900, h264).

## fallback.mp4

Command: `node renders/v2-slice/record-fallback.mjs` — the landing opened with `?demo=loss`
(`source-failure`, step 4, light). At 4.2 s the page calls `WEBGL_lose_context.loseContext()`; the
Canvas 2D renderer takes over from the same state.
Output: `renders/v2-slice/fallback.mp4` (11.1 s, 1440×900, h264, 372,087 bytes). After the loss the
script logs: `{"backend":"2d","reason":"lost-at-draw","cov":0.095}`.

Limits: headless SwiftShader frame emission is sparser than a GPU browser under load; timestamps are
preserved through the ffmpeg concat list, so motion is real-time but sampled.
