# Flume art-direction refinement — render runs (2026-12-29)

Machine: `opstree-Latitude-3410` (8 logical cores). WebGL in headless Chrome runs on SwiftShader
(`--use-angle=gl` reports "no webgl", so no hardware-GPU timing exists on this device).

Server: `python3 -m http.server 8421 --bind 127.0.0.1` in `renders/v2-artboards` (loopback only;
the slice preview on 8420 was left running and untouched).

## 1. Source stills — `node render-src.mjs parallel=3`

First batch (34 frames, exit 0, 645.7 s):

```
scene-tablet-dark.png 67s     scene-desktop-dark.png 131s   scene-tablet-light.png 65s
scene-desktop-light.png 152s  mech-collect-dark.png 150s    mech-store-dark.png 137s
line-wide-dark.png 253s       mech-clean-dark.png 114s      mech-analyse-dark.png 132s
row-normal-dark.png 97s       mech-deliver-dark.png 123s    row-backpressure-dark.png 85s
row-quarantine-dark.png 100s  row-failure-dark.png 94s      row-recovery-dark.png 93s
pebble-idle-dark.png 5s  pebble-explaining-dark.png 5s  pebble-validating-dark.png 5s
pebble-processing-dark.png 5s  pebble-waiting-dark.png 5s  pebble-warning-dark.png 4s
pebble-failure-dark.png 5s  pebble-recovery-dark.png 4s  pebble-hero-dark.png 6s
pebble 40px tiles (8) 3-4s each · pebble-bubble-dark/light 4-5s
done: 34 frames, 0 failed
```

Follow-up frames (all exit 0): mobile pager stills `mob-*-{dark,light}.png` (10 frames, 154 s,
24–54 s each); Pebble states re-rendered after the visor fix (19 frames, 69 s); daylight scenes
and mobile light stills after the daylight rig rework (8 frames, 119 s); tablet dark band after
re-framing (29 s).

## 2. Artboard captures — `node render.mjs`

```
01-landing-desktop-dark.png ok=true 3.7s     01-landing-desktop-light.png ok=true 3.3s
01-landing-tablet-dark.png ok=true 1.8s      01-landing-tablet-light.png ok=true 2.6s
01-landing-mobile-dark.png ok=true 1.7s      01-landing-mobile-light.png ok=true 1.6s
02-mechanisms.png ok=true 3.8s               03-states.png ok=true 4.4s
04-lumen-pebble.png ok=true 3.3s             05-workspace-dark-expanded.png ok=true 3.9s
05-workspace-dark-collapsed.png ok=true 2.6s 05-workspace-light-expanded.png ok=true 3.3s
05-workspace-light-collapsed.png ok=true 4.1s 06-visual-system.png ok=true 3.6s
07-compare.png ok=true 4.9s
```

(Workspace, tablet and comparison sheets were re-captured after layout fixes; the final files
are the ones listed in the PIL check below.)

## 3. Output check (PIL, 64×64 resize, distinct colours = non-blank)

```
01-landing-desktop-dark.png          1440x900     566 KB  colours64= 996
01-landing-desktop-light.png         1440x900     533 KB  colours64=1019
01-landing-mobile-dark.png           390x844      140 KB  colours64=1355
01-landing-mobile-light.png          390x844      136 KB  colours64=1421
01-landing-tablet-dark.png           834x1112     293 KB  colours64= 882
01-landing-tablet-light.png          834x1112     288 KB  colours64= 886
02-mechanisms.png                    2400x1864   1714 KB  colours64=1168
03-states.png                        2400x2839   2503 KB  colours64=1191
04-lumen-pebble.png                  2400x1615    913 KB  colours64= 763
05-workspace-dark-collapsed.png      1440x900     149 KB  colours64= 575
05-workspace-dark-expanded.png       1440x900     336 KB  colours64=1015
05-workspace-light-collapsed.png     1440x900     154 KB  colours64= 556
05-workspace-light-expanded.png      1440x900     336 KB  colours64= 938
06-visual-system.png                 1600x2085    398 KB  colours64= 906
07-compare.png                       2400x3080   2595 KB  colours64=1686
```

## 4. Feasibility measurements (same date)

- Shader sizes: `gl/mechanisms.js` 18,392 B raw / 4,712 B gzip (shader source alone);
  `gl/lumen.js` 9,251 B raw / 3,081 B gzip; `gl/studio.js` 2,198 B / 978 B gzip.
- Asset sizes in `src/`: Pebble 40 px tiles 22.9 KiB total (8); state portraits 2,031.9 KiB (10);
  mechanism portraits 2,645.5 KiB (5); mobile pager 1,200.4 KiB (10); state rows 1,954.4 KiB (5);
  landing scenes 1,597.8 KiB (2); tablet bands 741.0 KiB (2); wide line 1,026.5 KiB.
- Blender 5.3.1 at `/snap/bin/blender`; Cycles CPU baseline (factory sphere + plane, 32 samples,
  denoise, 640×360): 17.53 s.
- Hardware WebGL in headless Chrome: none (`no webgl`), so realtime GPU cost is unmeasured.

## Limits

- Renders are single-bounce SDF stills: no true occlusion between parts, no refraction, shadows
  from a simplified occluder SDF.
- Mobile/tablet interactivity (stage pager, collapse toggle) is shown as static states, not
  driven in a browser.
