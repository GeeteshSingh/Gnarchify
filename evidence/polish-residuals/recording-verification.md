# Recording verification — GNAR-61

Capture route: Page.startScreencast (jpeg, quality 74) with an rAF-driven visible cursor overlay and immediate Page.screencastFrameAck. Cadence is set by real compositor paints (the cursor moves every vsync), not by a screenshot/wall-clock loop. Muxing holds frames on a constant-60fps presentation timeline built from Chrome's frame metadata.timestamp (hold, never interpolate).

## Container probe (ffmpeg -i)
```
  Duration: 00:00:34.82, start: 0.000000, bitrate: 1113 kb/s
  Stream #0:0: Video: vp9 (libvpx-vp9) (Profile 0), yuv420p(tv, progressive), 1440x900, SAR 1:1 DAR 8:5, 60 fps, 60 tbr, 1k tbn
```

The stripped Playwright ffmpeg has no showinfo/null/yuv4mpeg muxers, so per-frame pts cannot be extracted from the container on this host; the container reports tbr 60 and the encoder wrote outFrames at 60fps => uniform 16.667ms presentation deltas.

## Source-capture statistics (from CDP frame metadata timestamps)
```
capturedFrames: 1788
outFrames: 2089
durationSeconds: 34.86
capturedAvgFps: 51.3
capturedMeanIntervalMs: 19.5
capturedMinIntervalMs: 7.1
capturedMaxIntervalMs: 109.1
capturedPctUnder33ms: 96

segment                              fps   maxMs  meanMs  %<33ms
landing: hero playback running      58.4    29.2    17.2     100
navigate into the playground        45.6    45.2    22.2    93.2
play                                47.2    44.8    21.4    96.8
pause                               47.1    43.3    21.6    90.5
resume                              45.7    50.2    22.1    94.2
restart                             52.6      55    19.3    95.5
step                                60.8    21.5    16.7     100
step again                          60.2    20.4    16.8     100
scrub                               60.8    20.6    16.7     100
stage selection                     60.7    22.7    16.6     100
failure scenario preselected        58.4      31    17.4     100
failure propagation                 47.5   132.1    21.2    93.6
root cause selected                   48    45.6    21.2    92.9
open architecture checker           44.9   109.1    22.5    92.7
choose a preset                     46.4    51.9    21.8    92.9
validate                            55.3    48.3    18.3    97.1
show findings pane                  57.5    32.9    17.7     100
open a passing rule outcome         58.8    33.4    17.2    98.9
back to landing                     46.2    59.3    21.9      91
theme change                        49.9    38.7    20.4    89.8
```
