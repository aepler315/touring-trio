# Touring ground motion

The physical stage now scrolls continuously without recentering the whole floor
at each ground slice. Touring keeps its fixed water-level camera, pixel mountain
backdrop and output-resolution wireframe performers. Midio Pixel is unchanged.

## Cause and correction

Previously `stageAnchor.groundY` followed a piecewise-constant, 90-world-pixel
support cell. The foreground subtracted that changing value from its transform,
so crossing a cell translated the entire mesh and cast vertically. At 220 px/s
this happened about every 409 ms. The 48 px wire-column phase already wrapped
continuously and did not cause the stutter.

`TouringGroundField` retains the existing musical spring samples but connects
their centers with continuous linear support. The physical contacts and exact
mesh knots share this curve; no render-only slope invents a separate floor. The
legacy GroundField's bar-shaped physics is unchanged. Presentation uses the
fixed base height, allowing local relief to pass without recentering the camera.

The foreground also used the latest 120 Hz actor position, ignoring the main
renderer interpolation. It now uses the same interpolated horizontal coordinate
as the scenery. Midio/Broshi and their shadows receive local support translations
from that displayed curve; actor physics is not mutated. Midasus keeps her flight
coordinates and her shadow uses the displayed floor. Both presenter and fallback
paths forward the coordinate, and resized captures retain the completed frame's
coordinate instead of querying a later state.

## Lakeside trail

The slate tread starts at the same support contour and extends toward the
viewer. A dark bevel separates the tread from the lower wirework, and the slate
colors cool as night falls. The tread and bevel draw at full output resolution
in both playback and capture. The joints scroll with the 48 px lattice and
become sparser at reduced rendering quality, while the tread and contact edge
stay visible.

## Verification, 2026-11-15

Before source: `efedc82`. Node 24.22.2; isolated muted Chromium 156.0.8078.4.
The full suite passed **5,872 cases: 5,852 passed, 20 skipped, zero failed**
(`.smoke/ground-full-tests.log`). Seventy focused ground, presentation, contact,
capture, performer and legacy tests passed. Separate ridgeview: 26 passed.
ESLint, the 497-module graph, production staging and diff checks passed. The
existing geographic CPU benchmark comparison passed (`.smoke/ground-engineering`);
it is not a ground-delivery or hardware benchmark.

- A real Canvas2D probe programs 240 frames over four seconds at a 60 Hz clock,
  using steady band inputs with 20 px contrast between adjacent samples. The
  former maximum whole-floor jump was 20 px/frame; the corrected value is **0**.
  Maximum support movement at a fixed screen point fell from 20 to **0.815 px per
  frame**. The five before/after images across a cell boundary were inspected.
  Artifacts: `.smoke/ground-motion-browser`, with the reproducer at
  `.smoke/ground-motion-browser.mjs`. The earlier 5 px ramp-input diagnostic is
  separate evidence under `.smoke/ground-stutter-audit`.
- A real Simulation/FixedStepClock trace at a programmed 144 Hz clock over four
  mesh wraps reduced held travel frames from 25 to one startup frame. Thereafter
  travel advances at 220/144 px per frame, instead of alternating held frames and
  1.833 px fixed-tick steps. See `.smoke/ground-clock-probe`.
- Exact support/mesh agreement, slice-boundary continuity, 48 px wire wraps,
  fixed base transforms, actor/contact projection without physics mutation and
  resized-capture coordinate retention are covered by regression tests. A fresh
  6,000-tick trim probe observed no visible-edge discontinuity.
- Production real-song exports cover 8/64/180/340/500 seconds at 1280x720,
  Classic+, Q0, and 64/340 seconds at 1920x1080, Classic, Q6. Same private Dual
  Summits WAV/hash and seed as [the sky review](touring-trio-starry-night.md).
  Cold replay pixels/state match. No blank/error frame, extra terrain payload,
  terrain GL draw/readback or procedural mountain strip was observed.
  Artifacts: `.smoke/ground-final` and `.smoke/ground-final-1080`.

| Matched frame | Previous Canvas operations | Corrected |
| --- | ---: | ---: |
| 1280x720 Q0, 64s | 1,487 | 1,483 |
| 1280x720 Q0, 340s | 1,608 | 1,606 |
| 1920x1080 Q6, 64s | 1,031 | 1,027 |
| 1920x1080 Q6, 340s | 1,108 | 1,106 |

No new canvas or GPU allocation. Peak accounted graphics is unchanged at
15.82 MiB normal / 33.40 MiB for 1080p Q6. Probe submission times are timer-limited
and establish no measurable speedup or delivered FPS. Q0 exports use SwiftShader;
Q6 reports Canvas2D. Physical JOYING, GPU time and thermal behavior were not run.

Two fresh reviewers checked support/trim behavior, presentation code and motion
frames, with no introduced blocking finding. An inherited limitation remains:
a fresh direct `Simulation.startAt()` initializes shared spring offsets at zero,
so its initial support differs from uninterrupted playback. This already occurs
with legacy GroundField; this change does not expand that initialization scope.
Standalone Trio seek reconstruction and repeated production cold seeks pass.
The known shot-planner 50 ms timing gate passed this run (49.8 ms cold minimum);
neither its implementation nor its threshold changed.

Reproduce the focused checks with `node --test test/touringSupportCurve.test.mjs
test/touringGroundMotion.test.mjs test/touringGroundPresentation.test.mjs
test/touringForeground.test.mjs`. Use the documented `tools/touring-trio-review.mjs`
with a new `.smoke/` output directory for real-song exports. Existing visual
baselines were not replaced.
