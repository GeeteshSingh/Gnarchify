# Flume art-direction targets — render run (2026-12-29)

Machine: `opstree-Latitude-3410` (device). Browser: `google-chrome --headless=new --enable-unsafe-swiftshader
--use-gl=angle --use-angle=swiftshader` (software WebGL, no GPU, no network).

Server: `python3 -m http.server 8421` in `renders/v2-artboards` (loopback only; the existing
slice preview on 8420 was left running and untouched).

## Command

```
cd renders/v2-artboards && node render.mjs
```

## Output (real, from the run)

```
01-landing-desktop-dark.png ok=true 16.7s
01-landing-desktop-light.png ok=true 16.0s
01-landing-mobile-dark.png ok=true 10.0s
01-landing-mobile-light.png ok=true 8.5s
02-mechanisms.png ok=true 53.1s
03-states.png ok=true 49.2s
04-lumen-aperture.png ok=true 30.5s
04-lumen-pebble.png ok=true 30.3s
04-lumen-vessel.png ok=true 33.0s
05-workspace-dark.png ok=true 14.5s
05-workspace-light.png ok=true 14.9s
06-visual-system.png ok=true 2.4s
```

Total 285.6 s, exit code 0. `ok=true` means the page's `window.__done` flag was reached, i.e.
every canvas on that page returned a compiled and linked program.

## Output check (PIL, 64×64 resize, distinct colours = non-blank / not a flat frame)

```
01-landing-desktop-dark.png        1440x900     655 KB  colours64=1153
01-landing-desktop-light.png       1440x900     640 KB  colours64=1045
01-landing-mobile-dark.png         390x844      216 KB  colours64=1471
01-landing-mobile-light.png        390x844      205 KB  colours64=1349
02-mechanisms.png                  2400x1712   1770 KB  colours64=1515
03-states.png                      2400x2599   2913 KB  colours64=1474
04-lumen-aperture.png              2400x1648   1217 KB  colours64= 735
04-lumen-pebble.png                2400x1668   1075 KB  colours64= 814
04-lumen-vessel.png                2400x1648   1192 KB  colours64= 696
05-workspace-dark.png              1440x900     482 KB  colours64=1337
05-workspace-light.png             1440x900     449 KB  colours64=1247
06-visual-system.png               1600x2085    398 KB  colours64= 906
```

All twelve targets render at their required size with non-trivial pixel diversity.

## Limits

- Renderer is a single-bounce SDF studio (soft SDF shadows, 4-tap AO, analytic environment
  reflections, CSS-composited bloom). No refraction through glass, no true occlusion.
- Shots are stills only; there is no motion recording for this package.
- SwiftShader timings (2.4 s for an HTML sheet, 30–53 s for a full 2400 px sheet) are software
  rasterisation only and say nothing about a real GPU.
