# Touring Trio: a living night sky

Touring now has its own dense, output-resolution night sky. The foreground and
performers retain the strongest contours; the Teton backdrop stays in the pixel
pass. The separate Midio Pixel repository is unchanged.

## Rendering

`TouringStarAtlas` generates 3,200 seeded stars, 2,048 galactic dust points and
32 spatially distributed hero stars. Four temperature groups, a curved galactic
cloud and absorbing dust lanes provide depth. Fractional star centers and fixed
subpixel footprints preserve tiny sources. Two continuous oscillators drive
brightness, sampled into 128 alpha steps. Varying tiny rectangle edges caused
large Canvas antialiasing flashes in the first browser probe; fixed footprints
avoid those shape changes. Batch storage is reused and there is no additional
canvas, image upload or GPU resource. Reduced quality retains every primary
star and half the galactic dust.

Touring's display exposure uses `artNight = .78 + .22 * cycleNight`; this is an
astral stage, not a daylight astronomy simulator. The actual celestial and
weather cycle is unchanged. Diagnostics retain both values. The crystalline
space ridge is quieter so its large luminous beads leave room for the stars.
The original celestial bodies, SkyEnsemble and Midasus's voyage atlas remain.

`TouringSkyMessages` paints small Dipper-, Cassiopeia- and Orion-like artist
arrangements, not a sky-position chart. Thin local links avoid a mesh of large
triangles. Occasional words and symbols grow out of star nodes: 18-second
windows every 96 seconds, with a phrase only every third window. Shapes and
letters use the existing vector glyph paths, not `fillText` or a HUD banner.
All choices, reveals, twinkles and fades reconstruct from seed and heard time.
The message layouts stay above the mountains and inside the overscan crop.

The sole Touring star painter runs inside the smooth sky before celestial and
terrain occlusion. Touring skips the legacy catalogue and idle constellation
weaver to avoid duplicate populations and drawing. The inherited geographic
comparison keeps its original astronomy. Reflecting water samples the completed
new sky before the output-resolution physical bodies draw.

## Verification, 2026-11-15

Node 24.22.2, Windows, isolated muted Chromium 156.0.8078.4. The full application
run contains **5,860 cases: 5,839 passed, 20 skipped, one failed**. The failure is
the unchanged geographic `shotPlanner.test.mjs` 50 ms gate: fresh-library minimum
rounded to 50.0 ms in the full run and measured 50.4 ms in isolation. The same
planner/test/fixture source in the prior checkout measured 49.4 ms. These files
are byte-identical; no planner threshold or behavior was changed. Logs:
`.smoke/night-full-tests.log`, `.smoke/night-shot-{isolated,control}.log`.

Final focused coverage (including the subsequently added crop regression),
ESLint, the 496-module graph and production staging passed. Separate `ridgeview`
has 26 passing tests. The existing geographic engineering CPU comparison passed
under `.smoke/night-engineering`; it does not measure the new star rasterizer.

Real-song production exports use the same private Dual Summits WAV/hash and seed
documented in [the depth review](touring-trio-depth-water.md). Final frames cover
8/30.348/64/180/318.348/340/500 seconds at 1280x720 Classic+, Q0, and
30.348/64/318.348/340 seconds at 1920x1080 Classic, Q6. Both phrase windows appear
in the actual scene. Repeated cold seeks match pixels and state, including a
phrase window at Q6. Every frame reports all 3,200 stars and three constellation
figures. No errors, blank frames, terrain GPU draws/readbacks or extra mountain
strip buffers were observed.

| Matched frame | Previous Canvas operations | New sky |
| --- | ---: | ---: |
| 1280x720 Q0, 64s | 1,849 | 1,487 |
| 1280x720 Q0, 340s | 1,968 | 1,608 |
| 1920x1080 Q6, 64s | 1,393 | 1,031 |
| 1920x1080 Q6, 340s | 1,468 | 1,108 |

Peak accounted graphics remains 15.82 MiB at Q0 / 33.40 MiB in the 1080p Q6 run.
These are operation/residency observations; they are not delivered FPS or total
browser memory. Artifacts: `.smoke/night-before`, `.smoke/night-final`,
`.smoke/night-final-1080` and the earlier `.smoke/depth-final-1080` baseline.

Actual pixel probes at 720p/1080p confirm exact replay and stable star centers
over consecutive 60 Hz frames. Fixed-footprint hero centroid movement measured
at most .0039/.0025 output pixels. A rare overlap of faint stars that change
alpha buckets still produced a 22-level RGB step at 720p, 8 at 1080p; no whole
star blink appeared. This limited Canvas overlap variance remains, rather than
claiming perfectly artifact-free output. See `.smoke/star-atlas-temporal-final`
and `.smoke/star-atlas-isolated-final`; isolated CPU submission median .8 ms /
p95 2.4 ms is a host diagnostic, not hardware delivery evidence.

The message probe confirms progressive node/link reveal and identical replay.
The crop regression covers 100 seeds x 12 windows including maximum twinkle
radius; an additional 1,000-seed analytic check also stays inside the crop.
Artifacts are under `.smoke/sky-message-probe`. Fresh independent review found
an initially clustered hero tier; the corrected spatial selection now covers
every sky quarter across the reviewed seeds. Revised pictures and integration
received no remaining blocking finding.

Physical JOYING, GPU timing and thermal delivery were not run. No baseline images
were replaced. Reproduce with `node tools/touring-trio-review.mjs --out .smoke/NEW
--times 8000,30348,64000,180000,318348,340000,500000 --browser CHROMIUM_PATH`.
Use a new directory and add `--width 1920 --height 1080 --quality 6 --grid classic`
for the reduced-quality output. The private audio is local evidence.
