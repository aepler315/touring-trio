# Massive growing mountains and parallax

The real pixel range now builds from its opening relief of .235 scenic-frame
heights to .46 heights, about **1.96×** as tall. A smooth heard-time curve
finishes that build at 42% of the recording and holds it thereafter. It changes
the artistic projection of the selected scan, not its source samples or route.
The water axis remains at .56 of scenic height; the camera, trio size and
physical support do not move with the growing backdrop.

Spur roots follow the measured far skyline. Depth increases toward their feet,
so the nearest points broaden by 10% and travel **1.298×** as fast as the roots.
Branches share their parents' projection. Foothills use intermediate depth;
the shoreline and spur feet share the near projection. Inverse sampling keeps
the near bands covering both screen edges. The procedural interior/shore can
extend beyond a source endpoint, while the measured skyline's finite route
stays within the source. No profile wrapping or per-peak fitting is introduced.

Amplified relief and interior depth are labeled artistic in Backdrop details.
Source names, checksums, 30 m samples, six-range choice and two-profile cache are
unchanged. Highest mature summits may extend about nine pixels beyond the top
of the 720p output after its 64px scenic reserve crop. This is intentional
massive framing; summits are not individually rescaled to fit. Starry sky
remains around the peaks and valleys. The completed scenery is still mirrored
before the output-resolution wireframe cast/stage, and the Dancing Ridge stays
a direct output layer below pixel near features.

## Verification on 2026-11-15

Node 24.22.2, Windows, Chromium 156.0.8078.4. Baseline runtime is clean commit
`0d84abcfdab3352623e88aa772ed675bfbdcdc3e`, archived to
`.smoke/range-depth-before` with both comparisons explicitly using Touring.
Candidate runtime digest:
`2497f80209ed2c77d246a05a6fdf716bfa80192f2fccb72cacd760171d549a9e`.

- Five relevant growth/parallax assertions failed on the original painter;
  after implementation the backdrop/catalog suite passed **17** tests.
- Broader ridge, reflection, cast, ground, fallback and source checks passed
  **57**. An independent reviewer ran **27** checks and a 1,728-geometry census
  covering all six scans, both directions, varied routes and malformed clocks:
  no nonfinite coordinates or branch/root attachment errors; at most 15 spurs.
- Full application suite: **5,943 total; 5,923 passed, 20 skipped, zero failed**.
  The unchanged shot-planner timing gate passed (fresh minimum 47.9ms).
  Separate ridgeview: **26 passed**. ESLint, the **500-module** graph, production
  staging and diff checks pass. No visual baseline was replaced.
- Isolated source/control comparisons pass at Q0 and Q6 for all six ranges,
  at 0/25/50/100% song time (400×225 and 640×360 native grids respectively,
  1280×720 output). A held-route diagnostic isolates vertical growth
  from changing skyline framing. Relief measures 199.28 → 390.08px in the
  848px scenic frame, and repeated pictures are byte-identical. All geographic
  module bytes/pins match the controls. Each traversal direction has 121
  consecutive geometry samples; seven forward picture checkpoints span two seconds.
  Near/root travel is 1.298× with monotonic motion and a maximum near step of
  .0847 scenic pixels at programmed 60Hz for that 600-second fixture.
- Actual production audio upload/export passes five matched 720p Q0 frames at
  8/64/180/340/500s and two 1080p Q6 frames at 64/340s. The retained local Dual
  Summits WAV has SHA-256
  `c2d1c716391a16c0a789866d11dd288366fcf8b63caf30f9d1030d48e1d27e24`.
  All seven ground-pass actor PNGs are byte-identical to the control, and
  simulation/camera state matches. Cold seeks reproduce exact pixels/state.
  The app reports a visible Midio, all three actor draws, a full-resolution
  Dancing Ridge, zero mountain strip sets and no terrain GPU draws.

Root and a fresh independent reviewer inspected isolated Tetons/Sierra and
whole-app early/late framing; all six isolated midpoint pictures were also
inspected. No blocking gaps, detached roots or performer-contrast regression
were found. Long shaded shoulders remain curved; amplification makes narrow
rock faces more prominent. These reviews are technical evidence, not automatic
owner approval of the artwork.

## Cost and limits

The painter adds no canvas, bitmap, graphics buffer, readback or terrain scene.
At the isolated midpoint, admitting the wider parallax margins adds 1–2 spurs:
**8–16 fills and 120–240 lineTo calls**, rather than another full rendering pass.
Serial warmed host Canvas submission comparisons (nine measured samples after
two warmups) give Q0 median ratios .857–1.0 with worst p95 delta +2.0ms, and Q6
ratios 1.0–1.4 with worst p95 delta +2.4ms. They include host raster work and
intentional output changes; they are not equal-output speed claims, GPU timing
or delivered frame rates. Timing deltas are recorded, not silently normalized
or presented as a device-performance gate.

Whole-app peak accounted graphics remains **15.82 MiB Q0 / 33.40 MiB 1080p Q6**,
with zero overcommits. Whole-app Canvas operations at 340s increase by eight
(1547 → 1555 at Q0; 1047 → 1055 at Q6); the other captured times are unchanged.
Physical JOYING, thermal delivery and GPU timings were **not run**. Browser
denied/late-asset scenarios were not rerun; existing fallback checks pass.

## Artifacts and reproduction

Local artifacts remain under `.smoke/`:

- `range-depth-{control,candidate}-q{0,6}/`: report, gallery, growth/motion PNGs,
  source identity, repeat hashes, path counts and timing comparisons.
- `massive-range-app-q0/`, `massive-range-app-q6-1080/`: full scene and isolated
  ground-pass actor pictures, actual source/clock/renderer/residency reports.
- `massive-range-integration-comparison.json`: actor bytes, state, peak graphics
  and cold-seek comparisons for both application captures.
- `massive-range-full-tests.log`: full regression output.

```sh
node tools/touring-range-depth-review.mjs --source BEFORE_CHECKOUT --mode baseline --quality 0 --out .smoke/NEW_CONTROL --browser CHROMIUM_PATH
node tools/touring-range-depth-review.mjs --quality 0 --baseline .smoke/NEW_CONTROL/report.json --out .smoke/NEW_CANDIDATE --browser CHROMIUM_PATH
# Repeat with --quality 6 and fresh directories.
node tools/touring-trio-review.mjs --before BEFORE_CHECKOUT --before-touring --out .smoke/NEW_APP --browser CHROMIUM_PATH
```

These tools use frozen runtime snapshots, isolated muted browsers and blocked
external requests. Keep output directories new. Midio Pixel is unchanged.
This revision updates PR #3 and does not merge or deploy it.
