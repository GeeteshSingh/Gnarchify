# V2 vertical slice — continuous recording (GNAR-82, 2026-12-28)

Command: `node renders/v2-slice/record.mjs` on `opstree-Latitude-3410`, headless Google Chrome with
SwiftShader, 1440×900, CDP `Page.startScreencast` (JPEG q85, every frame), encoded with ffmpeg 7.0.2
static (`libx264`, crf 24, yuv420p, 15 fps).

Tour driven in the recording: landing (light, 7 s) → landing Backpressure (dark, 6 s) → pipeline lab
walkthrough `?autoplay=1` (dark, 33 s: the 30-second failure and recovery) → Lens (light, 6 s) →
workspace (light, 6 s) → onboarding validation step (dark, 5 s) → landing recovery step (dark, 5 s).

Output: `renders/v2-slice/walkthrough.mp4` — **68.1 s, 1440×900, h264, 15 fps, 1,136,881 bytes**,
395 screencast frames (timestamps preserved through an ffmpeg concat list). Stills checked from the
recording at 4, 20, 32, 40, 50 and 60 s; the 32 s still shows the catch-up step (Collect working,
Store/Clean/Analyse/Deliver amber, 35 → 35 → 28 → 19 → 11).

Limits: headless SwiftShader frame emission is sparser than a GPU browser under load (395 frames over
68 s — the pipeline segment emits fewer frames than the others), so the motion in that segment is
sampled rather than 15 real fps throughout.
